# homeassistant: the notifier package (H1)

The agent inbox reaches John's iPhone through Home Assistant. The gateway on hera posts each interrupting item to a local-only webhook. A fixed script checks the item and calls the iPhone's notify action. A tap on a button comes back through a second automation to the gateway, with a one-time nonce that the gateway issued (design §14.1, §14.2; contracts C7). This directory holds that YAML, as files to paste, and the test that holds its patterns to the contracts. It belongs to slice 2: slice 1 does not use it.

| File | What it is |
|---|---|
| `packages/agent_inbox.yaml` | the package: two `rest_command`s, one script and three automations |
| `secrets.example.yaml` | the five secrets that the package names: the two addresses as the web mode has them, the other three as placeholders. The package itself holds no secret, and one address, the origin in `link_re` |
| `tests/test_ha_package.py` | the unit tests: the field patterns against C7.2's rules and C7.5's vectors, the package's structure, and, when jinja2 can be imported, its templates |

## What the package does

| Piece | What it does |
|---|---|
| automation `agent_inbox_webhook` | takes the gateway's POST on the webhook, which accepts the local network only and POST only, and runs the script with the body as `call` |
| script `agent_inbox_notify` | checks every field of `call` against C7.2's table, a link against `link_re`, which takes `https://inbox.hera.lan/item/<tag>` and `https://inbox.hera.lan/stream` and no other address. A call that fails a check is refused: nothing goes to the phone, hera is told (`invalid_call`, with the names of the fields and none of the text), and the script stops. Otherwise a `clear` becomes `clear_notification` for its tag, and a `notify` becomes one call of the iPhone's notify action, mapped as C7.2 says |
| automation `agent_inbox_answer` | on a tapped notification action whose identifier matches the inbox's pattern, `Later` excluded (C7.3), calls hera through `rest_command.agent_inbox_answer` |
| automation `agent_inbox_notify_failures` | reports to hera each warning and error that the companion app's notify module logs in Home Assistant's system log, for any device: `rate_limited` for a warning, `notify_failed` for an error. It cannot tell which notification failed, so it reports every one, the inbox's or not. It also reports, as `notify_failed`, each warning and error that the script and the answer automation log themselves, such as a notify action that no longer exists after the iPhone is renamed |

When hera does not answer, or refuses an answer without having told John itself, the answer automation sends one passive notification under the item's tag, with no buttons (C7.3):

- `Not sent: hera did not answer`, when the call fails, returns no status, or returns 500 or more without `"notified": true`;
- `Not sent: hera refused the answer`, for a 4xx without `"notified": true`;
- nothing otherwise: a reply that says `"notified": true` means the gateway has sent its own line.

Every pattern ends in `\Z`, not `$`, so a final newline is refused. The script and the two automations that carry nonces store no traces and run queued, in order. Both `rest_command`s verify the certificate that they are shown (`verify_ssl: true`), which is the gateway's name's in the web mode and hera's own with a gateway in the `addresses` mode (step 4), and time out after 20 s.

The package holds one address, the origin in `link_re`: `https://inbox.hera.lan`, the gateway's `origin` in production, written into the pattern as a literal and read from no secret and from no call (C7.2). Every other address lives in `secrets.yaml`. A body whose link is any other address is refused, the native app's link among them: `agentinbox://item/<tag>` and `agentinbox://stream`, which a gateway in the `addresses` mode composes (C7.1), fail the script's check as any other site's address does. So a gateway in the `addresses` mode is no caller of the package as it stands here. It is served by the package as it stood before `link_re` held the origin, which this repository's history keeps, and what the steps below say of the `addresses` mode is said of that arrangement.

For the gateway: the webhook body (C7.2) is posted as JSON, with a JSON `Content-Type`, to `/api/webhook/<agent_inbox_webhook_id>` on Home Assistant's LAN address, and answers arrive at hera's `/v1/ha/answer` with the header `X-Agent-Inbox-Secret`.

## Before you start

- Home Assistant 2024.10 or later: the package uses the `triggers:`, `conditions:` and `actions:` keys of that release.
- The by-hand tests of design §16.2 are done: they come first, before any step below, as the gateway's README has it too ("What John does first"). They need neither this package nor a gateway, and they settle what the answer event carries, which Home Assistant does not document (C7.3), so that what they show may change the package before it is installed (below, "Tests").
- The companion app is on the iPhone. For step 4's check in the web mode, the gateway's name answers on hera's nginx, which needs no gateway behind it; with a gateway in the `addresses` mode, hera's gateway is listening on its LAN address. The gateway need not have the notifier on: it answers `/v1/ha/*` with 404 until its `gateway.toml` holds the notifier's five keys (step 9; the gateway's README, "Notifications through Home Assistant").

## John's steps

These are H1's steps (design §16.0, §18), for slice 2, before the notifier ships and after §16.2's tests. Do them in order on Home Assistant's host, except where a step says hera. `CONFIG_DIR` stands for Home Assistant's configuration directory, the one that holds `configuration.yaml`, in the commands below.

### 1. Enable packages and copy the package

`configuration.yaml` needs:

```yaml
homeassistant:
  packages: !include_dir_named packages
```

If `homeassistant:` already has a `packages:` key, keep it and put the file where it looks. Copy `packages/agent_inbox.yaml` from this repository to `CONFIG_DIR/packages/agent_inbox.yaml`. The file holds no secret, and one address, the origin in `link_re` (above, "What the package does").

### 2. Add the five secrets

Copy the five keys of `secrets.example.yaml` into Home Assistant's `secrets.yaml`, and replace each placeholder:

| Key | Value |
|---|---|
| `agent_inbox_webhook_id` | `python3 -c 'import secrets; print(secrets.token_urlsafe(24))'`, 32 characters |
| `agent_inbox_secret` | `python3 -c 'import secrets; print(secrets.token_urlsafe(32))'`, 43 characters from 32 bytes (C7.3) |
| `agent_inbox_answer_url` | `https://inbox.hera.lan/v1/ha/answer` in the web mode; `https://<hera's LAN address>:7443/v1/ha/answer` with a gateway in the `addresses` mode |
| `agent_inbox_report_url` | `https://inbox.hera.lan/v1/ha/report` in the web mode; `https://<hera's LAN address>:7443/v1/ha/report` with a gateway in the `addresses` mode |
| `agent_inbox_notify_action` | his iPhone's notify action: in Developer tools > Actions, search `notify.mobile_app_` and copy the iPhone's name, not the iPad's. It is not a secret: it keeps the iPhone's name out of the pasted package |

Make the two random values on Home Assistant's host, so that the secret never exists on hera.

In the web mode the two addresses hold the gateway's own name, the host of its `origin`, and no port. The name is a virtual host of hera's own nginx (John's decision of 2026-11-18: the service runs on hera, with no proxy on Vulcan), so the name resolves to hera, Home Assistant calls it there, and hera's nginx hands the call on to the gateway on hera's loopback (the gateway's README, "The web mode"). The secrets hold the name and never an address of hera's. With a gateway in the `addresses` mode, hera's LAN address is the `lan` address in the gateway's `gateway.toml`, and 7443 is production's port (CC-1).

Check that no placeholder is left. This prints nothing when none is:

```sh
grep -n -E 'replace-with|<hera|<iphone' CONFIG_DIR/secrets.yaml
```

An unedited `agent_inbox_webhook_id` would be a valid webhook id that this repository makes public, so the check matters most for it.

### 3. Turn on the system log's events

`agent_inbox_notify_failures` listens for `system_log_event`, which Home Assistant fires only with this in `configuration.yaml`:

```yaml
system_log:
  fire_event: true
```

### 4. Trust the certificate the gateway's name presents

In the web mode the two `rest_command`s call the gateway's name, `inbox.hera.lan`, on port 443, with `verify_ssl: true`, and `verify_ssl: false` is no more an option than it was. The certificate that they are shown is the name's own, on hera's nginx. The gateway's CA has no part in it: a gateway in the web mode makes no certificate. Home Assistant's host must therefore trust the root of John's own authority, the one that signed the name's certificate, in the bundle that `REQUESTS_CA_BUNDLE` names in Home Assistant's environment.

Whether that bundle holds the root already is not written in this repository, so check it with Home Assistant's own interpreter, the same Python that runs it, with `REQUESTS_CA_BUNDLE` set to that file as it is in the service's environment:

```sh
python3 -c 'import os, socket, ssl; c = ssl.create_default_context(cafile=os.environ["REQUESTS_CA_BUNDLE"]); s = c.wrap_socket(socket.create_connection(("inbox.hera.lan", 443)), server_hostname="inbox.hera.lan"); print(s.version())'
```

It prints the version of TLS that hera's nginx agreed to, as `TLSv1.3`: a printed version means that the certificate was verified against the bundle, for the name. The check ends at hera's nginx, so it needs the name's virtual host and no gateway behind it. If it fails:

- `unable to get local issuer certificate`: the bundle does not hold the root. Name one bundle that holds the public CAs and the root together, as the NixOS lines below do for `ca.pem`, with the root's public certificate in its place; the restart of step 7 then applies it to the service.
- one of the four lines that the list below gives for Python 3.13 and later: the certificate that is refused is then the root or the name's own, which John's authority issues again, and nothing of the gateway's.
- `Name or service not known`, or another failure to find the address: Home Assistant's host does not resolve the name.
- a refused or timed-out connection: the name's virtual host is not up on hera, or hera does not take a connection from Home Assistant's machine on port 443.

**With a gateway in the `addresses` mode**

The two `rest_command`s call hera over TLS 1.3 with `verify_ssl: true`; `verify_ssl: false` is not an option (design §18). Home Assistant must therefore trust the CA that signs the gateway's certificate: `ca.pem`, in the gateway's `tls/` directory on hera (`~/.local/share/agent-inbox/tls/ca.pem`). It is a public certificate. Never copy `leaf.key`.

Home Assistant reads the bundle named by `REQUESTS_CA_BUNDLE` in its environment, so name one bundle that holds the public CAs and hera's `ca.pem` together. On a NixOS host:

```nix
security.pki.certificateFiles = [ ./agent-inbox-ca.pem ];  # hera's ca.pem
systemd.services.home-assistant.environment.REQUESTS_CA_BUNDLE = "/etc/ssl/certs/ca-certificates.crt";
```

Check the bundle with Home Assistant's own interpreter, the same Python that runs it, with `REQUESTS_CA_BUNDLE` set to that file as it will be in the service's environment. Put hera's LAN address in place of `<hera LAN>`, in both places:

```sh
python3 -c 'import os, socket, ssl; c = ssl.create_default_context(cafile=os.environ["REQUESTS_CA_BUNDLE"]); s = c.wrap_socket(socket.create_connection(("<hera LAN>", 7443)), server_hostname="<hera LAN>"); print(s.version())'
```

It prints `TLSv1.3`. The restart of step 7 then applies the setting to the service itself. If the check fails:

- `unable to get local issuer certificate`: the bundle does not hold `ca.pem`.
- `CA cert does not include key usage extension`, `Basic Constraints of CA cert not marked critical`, `Missing Authority Key Identifier`, or `Subject empty and Subject Alt Name extension not critical`: Python 3.13 and later verify certificates strictly by default. They refuse a CA certificate that has no `keyUsage` extension or whose BasicConstraints is not marked critical, and a leaf that has no authority key identifier, or that has an empty subject and a subject alternative name extension that is not critical. The gateway's certificates have to carry what CC-2 names: a critical BasicConstraints on the CA, and a subject (`CN=hera`) on the leaf. Home Assistant has no setting for it.
- a refused or timed-out connection: nothing listens at that address and port yet.

### 5. Keep the nonces out of the recorder

The script's calls and the tapped buttons carry one-time nonces, and Home Assistant's recorder would keep them in its database. The package already stores no traces for the script and the two automations that carry them. Add three event types to the recorder's exclusions in `configuration.yaml`, merged into the `recorder:` key that is there:

```yaml
recorder:
  exclude:
    event_types:
      - call_service
      - mobile_app_notification_action
      - system_log_event
```

`call_service` holds the notify call's data, `mobile_app_notification_action` the identifier of the tapped button, and `system_log_event` the system log's lines.

`rest_command` writes a call's payload into Home Assistant's own log, as a warning, whenever hera answers 400 or more, which hera does by design for a late tap on an answered item (409). That payload holds the nonce and any reply. So raise the level of that logger in `configuration.yaml`, merged into the `logger:` key that is there. This also silences those warnings for John's other `rest_command`s:

```yaml
logger:
  logs:
    homeassistant.components.rest_command: error
```

After the first refused answer, search Home Assistant's own log for an identifier (`grep -c AINBOX` on its log file, or on the journal where it runs under systemd). It should find none. If it finds any, the setting is not in effect: check it and restart. Until then, whoever can read that log file or that journal can read the nonces in it, and step 6 does not cover them.

### 6. Check who can read Home Assistant's files

Whoever can read Home Assistant's `secrets.yaml`, its `.storage/` directory or its database holds the secret, and can learn every nonce it forwards (design §13.12). hera must not reach them as johnw: only Home Assistant's service user, and root, may read them, and no account on that host that johnw on hera reaches over ssh may become either.

On Home Assistant's host, each of these must be owned by the service user and closed to its group and to others (a mode such as 0600 or 0700):

```sh
ls -ld CONFIG_DIR CONFIG_DIR/secrets.yaml CONFIG_DIR/.storage CONFIG_DIR/home-assistant_v2.db
```

If `recorder:` names another database (`db_url`), check who reaches that one in the same way. Then, on hera as johnw, run this for each account that its ssh reaches on that host (the hosts and users are in `~/.ssh/config`):

```sh
ssh ACCOUNT@HOST 'for f in CONFIG_DIR CONFIG_DIR/secrets.yaml CONFIG_DIR/.storage CONFIG_DIR/home-assistant_v2.db; do if test -r "$f"; then echo "READABLE $f"; elif test -e "$f"; then echo "closed $f"; else echo "unreachable $f"; fi; done; if sudo -n true 2>/dev/null; then echo "SUDO"; else echo "no sudo"; fi; echo "checked"'
```

It prints one line for each path, then `SUDO` or `no sudo`, then `checked`; without `checked`, the check did not run. `closed` means the path exists and that account cannot read it. `unreachable` means that account cannot even see whether the path exists: for the three files inside a closed configuration directory, that is the answer wanted, but for `CONFIG_DIR` itself it means the path is mistyped, so correct it and run the check again. `READABLE` and `SUDO` are gaps: close each before the restart, by tightening the permissions, taking the account out of hera's ssh reach, or removing its `sudo`. Also confirm that no share of that host (NFS, Syncthing) puts the configuration directory within hera's reach.

### 7. Check the configuration, then restart

In Developer tools > YAML, run Check configuration, and then restart Home Assistant. Afterwards Settings > Automations & Scenes lists `Agent inbox notifications`, `Agent inbox answers` and `Agent inbox notify failures`, and its Scripts tab lists `Agent inbox notify`.

### 8. Try the script by hand

The unit tests run the package's templates in jinja2 only, with a stand-in for Home Assistant's engine, so this is their test in Home Assistant itself. In Developer tools > Actions, in YAML mode, run these in order. Each runs without a gateway. Each call's `url` is production's link to the stream, which `link_re` takes; the script refuses a call with any other.

A quiet notification with no buttons. It lands in Notification Center, with no sound (level `passive`):

```yaml
action: script.agent_inbox_notify
data:
  call:
    v: 1
    op: notify
    title: Agent inbox check
    body: The script reached this phone.
    level: passive
    tag: "2805c8d5d9dfcc11"
    group: health
    url: https://inbox.hera.lan/stream
    action_data:
      tag: "2805c8d5d9dfcc11"
    buttons: []
```

Its withdrawal, which is best effort on iOS (design §9.7):

```yaml
action: script.agent_inbox_notify
data:
  call:
    v: 1
    op: clear
    tag: "2805c8d5d9dfcc11"
```

A refusal. Run the first call again with `level: critical`: nothing reaches the phone, and the script reports an `invalid_call` to hera, whose `/v1/ha/report` answers 404 until its `gateway.toml` holds the notifier's five keys (step 9). Once the notifier is on, the report of the same call is taken, with 200, and audited as `ha-report`; an `invalid_call` raises no notice in the app.

Values that look like numbers. Home Assistant reads a rendered value that looks like a number, a boolean or `None` as one, so the package renders each notify call's data as one mapping, inside which strings stay strings. This call has a tag and a group of sixteen digits, the title `42` and the body `1.50`. It must arrive titled `42`, with the text `1.50`; then the withdrawal above, with this call's tag, must remove it:

```yaml
action: script.agent_inbox_notify
data:
  call:
    v: 1
    op: notify
    title: "42"
    body: "1.50"
    level: passive
    tag: "1234567890123456"
    group: "6543210987654321"
    url: https://inbox.hera.lan/stream
    action_data:
      tag: "1234567890123456"
    buttons: []
```

One check of this kind waits for phase 2D: a reply button answered with `1.50`, for which hera must record the text `1.50`, not the number 1.5. No notification of the gateway's present build carries Reply (C7.2, C7.8), so there is no reply button to answer yet.

The failure report's names. `agent_inbox_notify_failures` listens for the script's own lines under the logger `homeassistant.components.script.agent_inbox_notify`, and the answer automation's under `homeassistant.components.automation.agent_inbox_answers`, the name that its alias gives it. To confirm the first, put a name that does not exist in `agent_inbox_notify_action` in `secrets.yaml`, reload scripts (Developer tools > YAML), run the first call again, and read the error in Settings > System > Logs: its logger must be that name. If it is another, put that one in the automation's trigger. Then restore the action and reload scripts again. Run with the notifier on at hera, this check reports its error to hera as `notify_failed`, which is the automation doing its work, and the app then shows `Notifications down` for ten minutes, after which the notice clears by itself. To confirm the second, find the answer automation's entity id under Settings > Devices & services > Entities, by searching `Agent inbox answers`. It is `automation.agent_inbox_answers` unless that id was already taken, in which case Home Assistant adds a suffix such as `_2`, and it changes if the entity is renamed. The logger is `homeassistant.components.automation.` followed by the part after `automation.`. If that differs from the trigger's name, put it in the trigger.

### 9. What hera then needs

The gateway's own setup takes five keys of its `gateway.toml` and one item of hera's login keychain (C7.6), and the gateway's README, "Notifications through Home Assistant", says how each is written and how the notifier is then turned on. The five keys are set together: with none of them the notifier is off, and with some and not all the gateway refuses to start. The secret itself is not among them: hera keeps only its hash, so that reading hera's files replays nothing (C7.3; design §13.12).

1. **`ha_host`**: Home Assistant's IPv4 address on the home LAN, the address from which hera sees this package's calls come. The gateway takes an answer and a report from that address alone (design §12.7, check H2).
2. **`ha_secret_sha256`**: the SHA-256 of `agent_inbox_secret`, as 64 lowercase hexadecimal digits, like every digest the contracts store (C6.5, C7.5). Make it on Home Assistant's host, at a prompt that does not echo, and carry only the hash to hera:

   ```sh
   python3 -c 'import getpass, hashlib; print(hashlib.sha256(getpass.getpass("agent_inbox_secret: ").encode()).hexdigest())'
   ```

3. **`ha_user_id`**: John's Home Assistant user id, the `user_id` of an event's context. The gateway refuses every other user (design §12.7, check H3).
4. **`ha_watch_id`**: the Watch's device id, the `sourceDeviceID` of an action tapped on the Watch, or the empty string where no Watch is told apart. The gateway records `watch` for that id and `iphone` for any other (CC-35).
5. **`ha_iphone`**: the id that John's iPhone has in the gateway's roster, which `agent-inbox devices` prints at hera. It is hera's own and nothing of Home Assistant's: the notifier works only while that device is an active one, and the answers given from a notification spend its rate (C7.7).

In the web mode `ha_host` and `ha_iphone` read otherwise: step 10 says how.

**The keychain item** holds the webhook's address: `https://<Home Assistant's LAN host>:8123/api/webhook/<agent_inbox_webhook_id>`, or `http://` on the LAN when Home Assistant serves no TLS. It is a secret, since it carries the id, so it is no key of `gateway.toml`: it is the generic-password item of hera's login keychain whose service is `agent-inbox-ha-webhook`, which the gateway reads once at its start through `/usr/bin/security find-generic-password -s agent-inbox-ha-webhook -w`, and which is therefore stored with `/usr/bin/security` on its access list, as the tag key is (C7.6; design §18). How the call travels is chosen there too, by two optional keys: `ha_webhook_pin`, the pin of this host's certificate for `https`, and `ha_webhook_http = true`, which plain `http` takes, with the risk that the gateway's README states.

Developer tools > Events shows the user id and the Watch's id. Listen to `mobile_app_notification_action`, send this notification from Developer tools > Actions (with the iPhone's name in place of `<iphone>`), and tap its button, once on the iPhone and once on the Watch:

```yaml
action: notify.mobile_app_<iphone>
data:
  message: Which device is this?
  data:
    actions:
      - action: ID_CHECK
        title: Tap
```

§16.2's tests settle which fields the event carries. The package ignores this button, because its identifier does not begin with `AINBOX`.

### 10. When the gateway's origin changes

The origin is the address under which the gateway serves its pages, the `origin` of its `gateway.toml`, and a notification's link is built from it. `link_re` holds it, so a package pasted for another origin, or for none, refuses every notification of the gateway: nothing reaches the phone, and hera is told `invalid_call`, which for the link it reads as a failed notify, so that the app says `Notifications down` while the two disagree (C7.4). The switch-over to the web mode is such a change, and so is any later change of the name. These are then John's, in this order (the design of 2026-11-16, section 15, act 14):

1. **Paste the package again**, as in step 1, since `link_re` holds the origin. The file of this repository is written for `https://inbox.hera.lan`; for any other origin the literal in `link_re` is changed in this repository first, with the tests and the contracts that hold it (C7.2, C7.5), and that file is the one to paste.
2. **Change the two address secrets** to the name's (step 2), and see that Home Assistant's host trusts the certificate the name presents (step 4). Then check the configuration and restart Home Assistant (step 7).
3. **Set the companion app to open links in Safari.** A notification's link is now a page of the web client, and the phone's pairing is Safari's: the key lives in Safari's storage. A link that the companion app opens in a view of its own lands in storage of its own, with no key, on the unpaired screen. The design's spike S5 shows which of the two the app does on John's phone, for a notification's `url` and for an Open button's `uri`, and the app's own setting for opening links decides it.
4. **Write hera's two keys**, in `gateway.toml` (step 9), and restart the gateway. `ha_host` is then Home Assistant's address as hera's nginx sees it, the IPv4 address from which Home Assistant's machine reaches hera, and the address that the virtual host's `/v1/ha/` location allows: the call reaches the gateway through hera's nginx, and the gateway takes the caller's address as that nginx saw it, not as its own listener's peer. `forwarders` is then the empty list, there being no proxy before hera's nginx (the gateway's README, "State and `gateway.toml`"). `ha_iphone` is then the phone's Safari pairing, named by the name it was paired under: after `agent-inbox pair --name phone` at hera, `ha_iphone = "phone"`. The active device that carries that name is the phone, and where more than one does, the one paired most recently: a pairing made again under it, as after the phone's browser lost its storage, is the phone from its confirmation, with no change of `gateway.toml`, no restart and no break in the notifications, whether or not the older entry is revoked. While no active device carries the name, Home Assistant's path is off. The key may hold the pairing's device id instead, which `agent-inbox devices` prints, and it then follows a new pairing only by a change of the key and a restart (the gateway's README, "In the web mode"). That pairing is the one a notification leads to, and the one whose revocation stops the path.

## Tests

```sh
cd /Users/johnw/src/sys/agent-inbox && /etc/profiles/per-user/johnw/bin/python3 -I -m unittest discover -s homeassistant/tests -v
```

They need only Python and PyYAML. They hold the patterns to C7.2's field table and C7.5's vectors, `link_re` to ten of them: production's two links, an item's and the stream's, are taken, and eight are refused, a tag one digit short, a link with a query, another site's address, an `http` link, another host that begins with the name, a name whose dot is another character, the stream's link under `https://inbox.vulcan.lan`, which was production's origin until 2026-11-18, and the native app's link. They check the package's structure: the webhook is local-only and POST-only, the answer automation's fields, its condition and its reading of `notified`, each word for word, and its two fallback lines, no stored traces and queued runs where nonces pass, the secrets match `secrets.example.yaml`, no `verify_ssl: false` sits in the package, and the one address in it is the origin in `link_re`. They also pin how values travel: each answer field rendered with `to_json` and read back with `from_json`, the report's tag the same way, and each notify call's data as one mapping template.

When jinja2 can be imported, six more tests run the package's templates in jinja2, with a stand-in for Home Assistant's reading of rendered values. Four check that `42`, `1.50`, `True`, `None`, `-0`, ` 42 ` and a tag of sixteen digits arrive as the strings they were. Two run the answer automation's own rules against C7.3: its condition keeps an identifier of the inbox's, Mark read's and Done for now's among them, and drops Later's, any other notification's and an action that is no string; and its `status`, `notified` and `fallback` step sends the automation's line for a refusal without `"notified": true`, as a 403 that says `"notified": false`, and none for a response that says `"notified": true`, as a 409. Without jinja2 the six are skipped: the gateway's venv has it, so `gateway/.venv/bin/python -I -m unittest discover -s homeassistant/tests` runs them all. Step 8 runs the templates in Home Assistant itself.

**The package is unchanged in phase 2C** (H-1), the phase that builds the gateway's notifier and its answer intake, and the by-hand tests of design §16.2 are John's own, which no build runs. If they show other event fields than `sourceDeviceID` and `sourceDeviceName`, no `reply_text` for text typed on the Watch, or another log name for a failed notify, two things of the package are what change, the answer automation, `agent_inbox_answer`, and the notify-failures automation, `agent_inbox_notify_failures`, with the vectors of `homeassistant/tests/test_ha_package.py`. Two places of the gateway then follow: `ha_watch_id`, by which it tells the Watch's answers apart, and C7.4's reading of a report, which takes `rate_limited` for the relay's limit only when its detail names the rate limit. The gateway's own tests render part of this package as well, read from `packages/agent_inbox.yaml` itself, for its development fleet's fake Home Assistant (the gateway's README, "The fake Home Assistant"): the script's `problems` with its patterns but for `link_re`, the `data` of the script's refusal step, the webhook automation's `call`, the `data` of the answer automation's call of hera, and the two `rest_command` payloads. A change to one of those is run against the gateway's tests too. `link_re` is the one pattern the fake does not take from the package: it reads a link by the pattern of its own configuration's origin, or of the native app's links where it has none (C4.6), since the package's literal takes production's origin alone. The gateway's tests hold that literal word for word, as the pattern of production's origin, so a change to it fails there until `hapackage.link_re_for` follows; the fake itself never reads it. A changed `link_re` is checked by this directory's tests and in Home Assistant itself. The fake renders nothing else of the package. Which taps the answer automation keeps, by its condition and `answer_action_re`, how its `status`, `notified` and `fallback` step reads hera's response, and the tag of the line it then sends are written by hand in the fake, from C7.3; the notify-failures automation's `kind` and `detail` and the script's own calls of the notify action are not run there at all. The tests of this directory alone hold those, most of them in the six that need jinja2, so a change to one of them is checked by this directory's tests and in Home Assistant itself, and no test of the gateway's would show it.
