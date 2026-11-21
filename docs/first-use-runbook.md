# First use of the web app: John's runbook

For John. It is his own checklist from today to the first real answer given in the web app at `https://inbox.hera.lan`, in order. Each step is one act of his, with the exact command or place, what he then sees, and what to do if he does not. No session takes a step for him: where a step needs another session's work, the step says what he waits for.

Written on 2026-11-17, from the gateway as built on the branch `work/web-gateway` at 6f0401e and the client on `work/web-app` at aea3bb0. The first form of the commit that first use runs is on the branch `work/web-first-use`, which holds the client, the gateway's branch, and the manifest with its icons. The coordinator names the final commit once answering is built and reviewed; step D1 says what that commit must hold. Where this runbook and `gateway/README.md` of that commit differ, the README is followed and the difference reported.

Corrected on 2026-11-17 from the nix-config session's report after it prepared the package: the two ports, the bundle's path, the token's proposed place, the factor helper and the webhook's transport.

Corrected on 2026-11-18 for your decision of that day: the agent inbox is served from hera under a name of hera's own, `https://inbox.hera.lan`, a virtual host on hera's nginx, and not through a vhost on Vulcan. Production is one proxy where it was two. The legend and sections B, C, D, E, H and K follow it, and step C3 is removed. A commit whose `gateway/README.md` or `homeassistant/README.md` still describes two proxies or the name `inbox.vulcan.lan` is behind this runbook on that one matter: there the runbook is followed, and the difference reported.

Corrected again on 2026-11-18, after the stream and answering (the phase W2) were merged into `work/web-first-use` at 5f45b98: "What is not in the app yet" and "What you give up for now" say what first use has, what it has not, and how the pages behave as they were built.

Corrected on 2026-11-19 from the nix-config session's answer to the vhost's request (its candidate branch `candidate/agent-inbox-input`, not published and not switched): the two files of the certificate, the sources the vhost admits, that the vhost is declared off until you turn it on, and that the phone is not among the sources until you give that session its address. The legend and sections A, B, C, D and I follow it.

Corrected on 2026-11-20, after the gateway's changes for the director's corrected line (`work/web-gateway` at 3a09c63) and the chat with a session (the phase W3, `work/web-app` at 87f874e) were merged into `work/web-first-use`. Three things changed. The director's line that first use needs is now its reviewed candidate, `work/agent-inbox-r1-r8-on-main-8` at `01a6eb017f8efa90f23ce33d40b2a11ce0ceebcc`, which is not landed yet; section F says how it lands and what the router copy's approval now depends on. `No, then chat` is off in that line, and the app does not offer it. And the switch of hera is written as it is practised: the nix-config session publishes and switches, on your word given in its own session; your act in such a step is that word, and being at hera's screen where the step says so. The legend's `<commit>`, sections C, D, F, J and K, "What is not in the app yet" and "After each later update" follow it.

Corrected again on 2026-11-20, at the close of the phase W3, which is built, reviewed and mended on `work/web-first-use` through f220f9a: the commit of first use holds the chat with a session. "What is not in the app yet" now names the chat among what first use has, as it was built, and no longer among what arrives later. "What you give up for now" gains what the chat's reviews and the mend of the reads of an item parked or accepted, where you can meet it.

Corrected again on 2026-11-21, at the close of the phase W4, the fleet dashboard, which is built, reviewed and mended on `work/web-app` through 5b901c0: this runbook now reads for a commit of first use that holds it. "What is not in the app yet" names the Fleet, a session's detail, a steward's and a topic, the pane and the inspector among what first use has, as they were built, and no longer among what arrives later. "What you give up for now" gains what the fleet's reviews parked or left for your word, where you can meet it, and its line on a screen pushed over a Positron chat says what Pane shows now.

Commands are for the packaged tool, `agent-inbox` on hera's `PATH`. The README spells the same commands `gateway/bin/agent-inbox`, from a checkout; that spelling is the development gateway's from now on. Never run the checkout's tool without `--env dev`: against the production state directory it may move the store to a version the packaged gateway refuses.

## Placeholders

No address, secret or token is written in this file. The table is a legend: where a value is settled it stands in the last column, and the steps below are written with it.

| Placeholder | Stands for | Who fills it | Value |
|---|---|---|---|
| `<commit>` | the commit that first use runs; its first form is on the branch `work/web-first-use` | the coordinator | named on 2026-11-18: `e6a5880ba933e770ab9ef9724d08df4f0deaad85`, on `github/work/web-first-use` and, since that night, reachable from `github/main`; the nix-config session's candidate pins it. Since 2026-11-20 that commit is no longer enough: it lacks the gateway's changes for the director's corrected line, so no router copy is approved on its package (F3), and the coordinator names a later commit that holds them (D1) |
| `<P_gw>` | the gateway's loopback port on hera, to which hera's vhost proxies | the nix-config session, in its answer to the route's request of 2026-11-17 | chosen on 2026-11-17: `7443`, which is also the gateway's default; it stays |
| `<P_route>` | until 2026-11-18, the port of the route's own server on hera's listen addresses | nobody any more | no longer used since 2026-11-18: `8447` was chosen on 2026-11-17, and the vhost on port 443 takes the route's place |
| `<Vulcan_addr>` | until 2026-11-18, Vulcan's address as hera sees it, for `forwarders` | nobody any more | no longer used since 2026-11-18: `forwarders` is the empty list (D4) |
| `<HA_addr>` | Home Assistant's address as hera's nginx sees it: Vulcan's address as hera sees it, since Home Assistant runs on Vulcan; an IPv4 address | the nix-config session reports what it knows, in its answer to the vhost's request, or you measure it at hera; you confirm it | reported on 2026-11-19, not confirmed: the nix-config session proposes Vulcan's LAN address as its host registry holds it (`hosts.vulcan.ipv4.lan`), inferred from Home Assistant running as a service of the host; C1 says how you measure it |
| `<cert_file>`, `<key_file>` | the two files from which hera's nginx reads the certificate for `inbox.hera.lan` and its key | the nix-config session, in the same answer | named on 2026-11-19: `~/hera/inbox.hera.lan.crt` and `~/hera/inbox.hera.lan.key`, beside the key of `hera.lan` |
| `<bundle_dir>` | the path `web_root` names | the nix-config session | reported on 2026-11-17: `~/.local/share/agent-inbox-web`, one Home Manager link to the bundle derivation's output directory, which follows the bundle across upgrades |
| `<token>` | the read-only GitHub token | John | never written here |
| `<device id>` | a device's id, 12 lowercase hex, as `agent-inbox devices` prints it | read at the step | read at the step |
| `<John's address>` | the contact address for web push; not used at first use | John | never written here |

## Before the first step

- [ ] Read section 6.3 of `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md`, its row on whoever controls Vulcan's nginx. The design was written for a page served under Vulcan's name. Since 2026-11-18 the page is served under hera's name by hera's own nginx, so read the row with hera's nginx in Vulcan's place: Vulcan's nginx no longer stands between your browsers and the gateway, and whoever can issue a certificate for the name, your CA, still joins what the inbox trusts. The design asks that this be read before the name is used for real.
- [ ] Read "What you give up for now" at the end of this file.

## A. The token and the source

One decision of yours comes before A1 and A2, and it is not made yet. The nix-config session proposes that the token live in your pass store and be placed only in your user Nix configuration on hera, as an include file of mode 0600 that holds an `access-tokens` line, and never in the system configuration. The name of the pass entry is not settled either: the nix-config session proposes it, and you decide. Your user configuration already has one `access-tokens` line, and Nix takes one token for a host name. So you decide whether the token that is there already serves, or one token must cover both uses. Where the existing token serves, there is no token to create at A1. Where one token is to cover both uses, it needs what the existing use needs beside A1's one permission, and A1's "If not" line is read with that in mind.

Reported on 2026-11-19: the nix-config session relocked the input at `<commit>` on hera, and hera's Nix fetched the private repository with the token it already has. So on hera the existing token serves, and there is nothing to do at A1 and A2 unless you want a token limited to this one repository in its place. A3 still stands.

- [ ] **A1. Create the token.** On GitHub: Settings, Developer settings, Personal access tokens, Fine-grained tokens, Generate new token. Repository access: Only select repositories, `jwiegley/agent-inbox`. Repository permissions: Contents, Read-only. Nothing else.
  - See: the token shown once.
  - If not: a token with more than read access to that one repository is not the one asked for; delete it and make another.
- [ ] **A2. Put the token in your secrets**, by your decision above: as proposed, in your pass store under the name you settle with the nix-config session, so that the include file of your user Nix configuration on hera holds `access-tokens = github.com=<token>`. It is written in no repository and no chat, and it is no part of the system configuration.
  - See: the nix-config session's build of hera's configuration fetches the input (step D2).
  - If not: a fetch that answers 404 is GitHub's answer for a private repository without access. Check the token's repository and its expiry.
- [ ] **A3. See that `<commit>` is on GitHub.** In the checkout, `git -C ~/src/sys/agent-inbox fetch github && git -C ~/src/sys/agent-inbox branch -r --contains <commit>`.
  - See: a line that names a branch of `github`, the one the coordinator gave with `<commit>`; for the commit's first form that is `github/work/web-first-use`.
  - If not: the commit is not on GitHub. The coordinator pushes the branch, at your word; report the missing commit to the coordinator.

## B. The certificate and the DNS record

Both may be done today: the nix-config session named the certificate's two files on 2026-11-19.

- [ ] **B1. Issue the certificate** for `inbox.hera.lan`, from your own root CA, the one your devices already trust, by the means you issue your other names' certificates with. The act is yours and never an assistant's. Put the certificate at `~/hera/inbox.hera.lan.crt` (owner `johnw`, mode 0644 is enough) and its key at `~/hera/inbox.hera.lan.key`: a regular file and not a symbolic link, owner `johnw`, mode 0600, and the key of that certificate. hera's launcher checks the key's four properties before it starts nginx and refuses to start it otherwise. Neither file goes into a repository. nix-config has no renewal list for hera's certificates: this one is renewed by your hand, as `hera.lan`'s is.
  - See: `ls -l <cert_file> <key_file>` lists both files, and `openssl x509 -in <cert_file> -noout -text | grep -A1 'Subject Alternative Name'` prints a line that holds `DNS:inbox.hera.lan`.
  - If not: do not turn the vhost on at C2. The vhost shares port 443 with hera's oMLX gateway in one nginx for each listen address, and nginx starts none of its servers while one server's certificate or key is missing: a vhost turned on without its files would stop the whole gateway, oMLX's routes included. That is why the vhost is declared off (`enable = false`) until you say otherwise.
- [ ] **B2. Add the DNS record** for `inbox.hera.lan` in Technitium's console, pointing at hera, unless a wildcard for hera's names already answers. The address is yours to choose: one of hera's that your devices reach on the LAN and over WireGuard, and one that the vhost listens on. By the nix-config session's answer the vhost listens on the two addresses hera's gateway listens on today, hera's LAN address and its overlay address (`hosts.hera.ipv4.lan` and `hosts.hera.ipv4.overlay` in its registry), and WireGuard peers reach hera at its LAN address.
  - See: on hera, `host inbox.hera.lan` prints that address.
  - If not: correct the record before step C2.

## C. The request, its build, and the switch on your word

The request is `docs/requests/2026-11-18-production-vhost-hera.md`. The coordinator sends it to the nix-config session, which owns hera's configuration. It is the only request: the two of 2026-11-17 are closed, hera's route superseded by this one and Vulcan's vhost withdrawn. For the name and its proxy there is no Vulcan session to wake and no switch of Vulcan.

- [ ] **C1. Wait for the answer.** The gateway's loopback port stays 7443, as the nix-config session chose it; the route's port, 8447, is no longer used. The answer holds what the request's five questions ask: how hera's nginx serves the name on port 443, and on which of hera's addresses; `<cert_file>` and `<key_file>`, for B1; the sources the vhost admits; whether hera's nginx adds anything to every vhost; and `<HA_addr>`, as far as that session knows it. The sources are yours to confirm: the request's default is the same sources that hera's other LAN-facing names admit, and they must hold your Macs on the LAN, your phone over WireGuard, and hera itself.
  - See: the session says its change is built and waits for your word to switch, names the commit it made, and has answered each of the five.
  - If not: nothing is switched on a request that is not answered. A question left open goes back through the coordinator.
  - Answered on 2026-11-19, from a candidate that is not published: the five answers are in `~/Products/nix-session/agent-inbox-answers.md` and that session's report in `~/Products/nix-session/agent-inbox-report.md`. What they leave to you:
    - **The sources, to confirm.** The vhost admits six single addresses and no other: hera's two listen addresses and Clio's four (LAN, WiFi, WireGuard and overlay, as the registry names them). That is narrower than the gateway's own list on purpose: Vulcan, another WireGuard peer and the three servers that use oMLX are left out.
    - **The phone, to add.** The phone is NOT admitted. nix-config's registry holds no address of the phone, and the module takes single addresses, never a subnet. Give the nix-config session the phone's WireGuard address, for its registry and the vhost's list, before step I1; until then the phone's Safari is answered by nginx's 403. The same holds for an iPad and for any other device of yours that is not Clio or hera.
    - **`<HA_addr>`, to confirm.** `/v1/ha/` admits Vulcan's LAN address alone, by inference. To measure it: on Vulcan, `ip route get` with the address that `inbox.hera.lan` resolves to prints the `src` Vulcan would use; or on hera, while Home Assistant makes a real call, `sudo tcpdump -n -i any 'tcp dst port 443 and tcp[tcpflags] & tcp-syn != 0'` prints the source of each new connection and nothing of a request. While the line is wrong, Home Assistant's call is refused by nginx's 403 before it reaches the gateway and counts toward no breaker.
    - **Nothing is added to the vhost's responses** but nginx's own `Server` and `Date` in place of the gateway's. Two nginx defaults apply that the request did not name, and both are right for the inbox: a request body of at most 1 MiB (the gateway's own cap is 64 KiB) and a client send timeout of 60 s (it runs only while a client takes nothing of a write that is waiting, never while the stream is idle).
    - **Before that session publishes**, it still runs the gateway's and the client's suites as a build under nixpkgs' own aiohttp 3.14.5.
- [ ] **C2. Review, turn the vhost on, and give your word for the switch of hera.** B1 and B2 come first. The candidate declares the vhost with `enable = false`, so a switch made before then renders nothing of it and restarts nothing of hera's nginx. With both files in place, tell the nix-config session to set `enable = true` (one line of `config/darwin.nix` in its candidate) and give it your word for the publication and the switch. That session then publishes and switches hera, in its own session; you do not run the switch yourself.
  - See: on hera, `curl -s -o /dev/null -w '%{http_code}\n' https://inbox.hera.lan/pair` prints `502`, since no gateway runs yet.
  - If not: a certificate error means the Mac does not trust the root, or B1's files are not the name's; a failure to resolve is B2. A refused connection means hera's nginx does not serve port 443 on the address the record names, and `403` means the vhost does not admit hera's own address; for either, the nix-config session reads its own change again.
- **C3.** (step removed 2026-11-18: there is no vhost on Vulcan and no switch of Vulcan. Production is one vhost, hera's, switched in at C2.)
- [ ] **C4. See that `/v1/ha/` is closed to all but Home Assistant.** On hera, never on Vulcan: `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://inbox.hera.lan/v1/ha/answer`.
  - See: `403`.
  - If not: the vhost's `allow` line for `/v1/ha/` is wrong. Report it to the nix-config session before step H. Do not run this check on Vulcan: Home Assistant runs there, so a call from Vulcan may come from the allowed address and pass, and once the notifier is on a call without the secret counts toward the breaker.

## D. The package, `gateway.toml`, the tag key, and the switch of hera on your word

- [ ] **D1. Wait for the coordinator to name `<commit>`**, and for the nix-config session to say that it passes the five rows of the packaging brief's section 7.1: the store at version 11, `ha_iphone` by name, `push_contact` and the commit's variable present, a whole bundle, and, since 2026-11-18, a production gateway that takes `forwarders = []`.
  - See: the session's statement, with the bundle's id, 64 hex. Reported on 2026-11-19 for `e6a5880`: the package's install checks hold the rows, so a commit that fails one fails to build; the three packages built and passed; the bundle's id is `b5379cc29a28961c39e14b42e434db48d4f12725a1efdb1fe810dae37091a643`.
  - If not: a commit whose build says `not yet whole` cannot serve in production, and a commit without the fifth row refuses the `gateway.toml` of D4. First use waits for a commit that passes all five.
  - When the coordinator names the final commit, only the pin and its lock node change in nix-config, and the lock node needs your token (A2).
  - Since 2026-11-20 the commit must hold one thing more, which is no row of section 7.1 and which no install check reads: the gateway's changes for the director's corrected line, merged into `work/web-first-use` on that day. `e6a5880` does not hold them. The coordinator's check of the commit it names: `git merge-base --is-ancestor <change> <commit>` exits 0 for each of `ab968368220c4b31511028305584f5d4ac462383`, `0873a049d46b2d7aeaae2a503cd39f594bb3a79e` and `b0869ca3e3fbfbef437c76e7d93df569ebcf95c7`. A package pinned at `e6a5880` may be switched in, paired and read, but the router copy is not approved on it (F3).
- [ ] **D2. Wait for the package's build** and its checklist (the brief's section 10), which the nix-config session runs without touching hera's state.
  - See: its statement that the gateway, the bundle and `inbox-declare` build, and that the rendered agent holds `AGENT_INBOX_COMMIT` equal to `<commit>`. The value of `<bundle_dir>` is reported already: `~/.local/share/agent-inbox-web`.
  - If not: nothing is switched.
- [ ] **D3. See that production has no state yet.** On hera: `ls -la ~/.local/share/agent-inbox`.
  - See: `No such file or directory`.
  - If not: a directory with an `inbox.sqlite3` in it is an earlier trial's store. Stop and tell the coordinator; do not delete it unasked.
- [ ] **D4. Make the state directory and `gateway.toml`.** On hera, as it stands here; no value is left for you to fill in:

  ```sh
  mkdir -p -m 700 ~/.local/share/agent-inbox
  cat > ~/.local/share/agent-inbox/gateway.toml <<'TOML'
  listen = "loopback"
  port = 7443
  origin = "https://inbox.hera.lan"
  web_root = "~/.local/share/agent-inbox-web"
  forwarders = []
  factor = "localauth"
  positron_hosts = []
  TOML
  ```

  `web_root` is written with its leading `~`, which the gateway expands; the shell does not, inside the quoted here-document. The path is one link that follows the bundle across upgrades, so the line is written once. `port` is 7443, the gateway's default, and the same number hera's vhost proxies to; the line may be left out, and the file then shows six lines.

  `forwarders = []` is the empty list, written on purpose: the key is required in production, and the empty list says that no proxy stands before hera's own nginx, whose word on a client's address is the only one taken.

  `positron_hosts` takes the names of the hosts whose every session is Positron work, each in quotes. A Positron item's text is then fetched on demand and never stored in a browser. A host left out, whose Positron sessions agent-deck does not group under Positron, has its text cached like any other.
  - See: `cat ~/.local/share/agent-inbox/gateway.toml` shows seven lines and no angle bracket.
  - If not: a placeholder left in the file stops the gateway at its start, with the key's name in `launchd.log`. A gateway of a commit from before the fifth row of D1 refuses the empty list there, with `forwarders must be a list of 1 to 4 IPv4 addresses, each once`; that is D1's, and the coordinator's to resolve, never a reason to write an address into the list.
- [ ] **D5. Make the tag key**, in the login keychain: `security add-generic-password -s agent-inbox-tag-key -a "$USER" -T /usr/bin/security -w "$(head -c 32 /dev/urandom | base64)"`.
  - See: no output. The key is made once and kept: it names every item's tag.
  - If not: a refusal that says the item already exists in the keychain means an earlier trial made one; it may stand.
- [ ] **D6. Give the nix-config session your word to switch hera** for the package, with the package's two options on. Both are off by default in nix-config: one is for the tools and the bundle's link, the other for the agent, and the nix-config session names the two. That session publishes and switches, on your word given in its own session. Be at hera's own screen for it: the agent starts at the switch, and what it may ask is asked there.
  - See: nothing asks anything on hera's screen. `tail -n 5 ~/.local/share/agent-inbox/gateway.log` shows `server.started` and then `server.listening` with the listener `loopback`; `cat ~/.local/share/agent-inbox/launchd.log` prints nothing.
  - If the keychain asks: answer Always Allow, then `launchctl kickstart -k gui/$(id -u)/org.newartisans.agent-inbox`, until a start asks nothing.
  - If `launchd.log` holds a sentence: it names the fault and the key. `index.html is not a file of the bundle` or `manifest.webmanifest is not a file of the bundle` is the bundle or `web_root`, the nix-config session's; `origin is required`, or another key's name, is D4; `the keychain would not give up the tag key` is D5. launchd tries again every 10 s, so correct the cause and read the log again.

## E. The first checks, and hera's factor

- [ ] **E1. The listener.** `lsof -nP -iTCP:7443 -sTCP:LISTEN`.
  - See: one address, on loopback, and no other.
  - If not: a second address means the gateway is not in the web mode; read D4's first line.
- [ ] **E2. The page through the vhost.** On hera: `curl -s -D - -o /dev/null https://inbox.hera.lan/pair`.
  - See: status `200`, a `Content-Security-Policy` header, and `Strict-Transport-Security: max-age=31536000`.
  - If `502`: the gateway is not running, or `port` in D4 is not the port hera's vhost proxies to, 7443; compare the two. If `404` on every path, with `not_found`: hera's vhost does not send the gateway's own `Host`, `127.0.0.1:7443`; the nix-config session's. If a header is there that is neither the gateway's nor nginx's `Server` or `Date`: hera's nginx adds it, which the request forbids; report its name to the nix-config session.
- [ ] **E3. The bundle that was built is the bundle that is served.** `curl -s https://inbox.hera.lan/build.json | cmp - ~/.local/share/agent-inbox-web/build.json && echo same`.
  - See: `same`.
  - If not: the gateway was not restarted on the new bundle; `launchctl kickstart -k gui/$(id -u)/org.newartisans.agent-inbox`, and tell the nix-config session. The agent's command waits on the bundle's store path, so a switch that brings a new bundle is meant to restart the agent by itself.
- [ ] **E4. The forwarded address arrives.** `grep -c proxy.no_forwarded_address ~/.local/share/agent-inbox/gateway.log`, after E2.
  - See: `0`.
  - If not: something reached the loopback port without the vhost, or the vhost dropped the header. Send nothing to `127.0.0.1:7443` by hand; every check goes through the name.
- [ ] **E5. The signed API refuses the unsigned.** `curl -s https://inbox.hera.lan/v1/sync`.
  - See: a JSON refusal whose `code` is `signature_missing`.
- [ ] **E6. Build and install hera's factor.** You build the helper yourself, with `swiftc`, as `gateway/README.md` says under "Hera's factor", "Touch ID or the Apple Watch (`localauth`)". The package does not build it, and the nix-config session recommends that it stay so: the helper needs no signing identity, no entitlement and no privacy grant, and the copy installed in the state directory is the one that runs. With "Use Apple Watch to unlock apps and your Mac" on in hera's System Settings and the Watch unlocked on your wrist, from the checkout: `swiftc -O ~/src/sys/agent-inbox/gateway/factor/hera_factor.swift -o "${TMPDIR:-/tmp}/hera-factor" && agent-inbox factor install "${TMPDIR:-/tmp}/hera-factor"`.
  - See: the helper copied to `~/.local/share/agent-inbox/bin/hera-factor`, and a line `factor_helper_sha256 = "..."` added to `gateway.toml`.
- [ ] **E7. The factor's first check, at hera's keyboard.** `~/.local/share/agent-inbox/bin/hera-factor "Test the agent inbox factor"; echo "exit $?"`. Run it twice: approve once, cancel once.
  - See: the Watch asks. `exit 0` after the approval, `exit 1` after Cancel.
  - If it exits 1 at once, with `No companion device was discovered.` or `Biometric accessory is not paired.`: the Watch is not found. Check the System Settings switch and the Watch. No browser can be paired until this check passes. The other factor is a YubiKey: `ykman otp info` first, since the next command replaces what slot 2 holds; then `ykman otp chalresp --touch --generate 2`, `factor = "yubikey"` in `gateway.toml`, and a restart.

## F. The director's line, then the router copy, in that order

The gateway types nothing into a session until a copy of the director's router is approved. The order matters: the live director is reloaded first, and only then is its commit approved. The other way round pauses answers until the reloaded director has opened its stores.

As of 2026-11-20 the director's line is NOT landed. The line that carries what the inbox needs is the director's reviewed candidate, the conductor repository's branch `work/agent-inbox-r1-r8-on-main-8` at `01a6eb017f8efa90f23ce33d40b2a11ce0ceebcc`, the corrected line. It takes the place of `work/agent-inbox-r1-r8-on-main-7` at abe264a, which this runbook named before and which is neither landed nor approved. First use now depends on three things, in this order:

1. The director is reloaded on the candidate's commit: your word, given in the director's own session (F1).
2. The package on hera is of a commit that carries the gateway's changes for the corrected line (D1). The package pinned at `e6a5880` does not, and must not be used for the approval.
3. Only then is that commit approved as the gateway's copy (F3).

- [ ] **F1. Give your word in the director's own session** for the candidate, `work/agent-inbox-r1-r8-on-main-8` at `01a6eb017f8efa90f23ce33d40b2a11ce0ceebcc`. Its landing is your word there and no other session's act. It goes by the procedure of the paired landing package, `~/Products/agent-inbox-paired-landing-20261119/LANDING.md`: its section 3 is the procedure, and its section 5 the question it puts to you, with what each answer costs. By that procedure the director announces an hour, stops the bridge and every writer of its stores, lands the commit on the conductor's main, makes the migration of its two stores alone, and starts the bridge and the heartbeat again. Discord's ingress is down for some minutes meanwhile, and what you write in Discord in those minutes is not read later: send it again.
  - See: the director reports the landing verified and the commit that is live. `git -C ~/.local/share/agent-deck/conductor rev-parse HEAD` prints that commit.
  - If the commit is not the one above: the line was composed again before its landing. Ask the coordinator to confirm the new id before F3; the gateway's contracts and tests name the candidate by its id.
- [ ] **F2. Read the commit's markers.**

  ```sh
  git -C ~/.local/share/agent-deck/conductor grep -e '^APP_OPS' -e '^APP_ONE_TIME' HEAD -- director/discord_qna.py
  git -C ~/.local/share/agent-deck/conductor grep -e '^APP_HANDOVER' HEAD -- director/direct_threads.py
  ```

  - See: `APP_OPS` naming `answer`, `text` and `chat` and nothing else, `APP_ONE_TIME = True`, and `APP_HANDOVER = True`.
  - If one is missing: the live commit is not the line the inbox needs. Do not approve it; tell the coordinator.
  - If `APP_OPS` names `no-then-chat`: the wrong commit is live. Do not approve it; tell the director and the coordinator.
- [ ] **F3. Approve the live commit as the router copy.** `agent-inbox approve-router <the commit F1 printed>`. Two things come first, and both must hold: the director has reported its landing verified, so that the reloaded director has opened its stores (F1); and the package on hera is of a commit that carries the gateway's changes for the corrected line (D1), never the package pinned at `e6a5880`. Without those changes the gateway names its own newest message for a reply that named none, which after a hold that followed a send can be the message shown for that hold.
  - See: `No router copy is approved yet.`, the commit with its time and subject, the six `director/` files each with its SHA-256, and a question. Read the commit with git before `y`. After it no page reads paused, and the copy's record gives the capability `no_then_chat` as false.
  - If it warns that the commit lacks R1 and R2: answer no.
  - If the copy was approved before the director was reloaded on that commit: answers are paused, and nothing is typed. A page reads `Answers paused on router until you approve the refresh.`, or the same of `discussion`, and each write through a paused path is refused. It reads like a fault and is none. No second approval clears it: it clears by itself at the gateway's first check of the stores after the reloaded director has opened them. So wait for F1, and approve nothing again.
- **`No, then chat` is off in the corrected line.** Its `APP_OPS` holds `answer`, `text` and `chat`, the approved copy gives the capability as false, and the app does not offer `No, then chat`. It comes back only by a later change of the director's line, a commit of its own, and F1 to F3 again for that commit.

## G. inbox-declare and the stewards' text

- [ ] **G1. See that `inbox-declare` is on hera's `PATH`.** `inbox-declare --help; echo "exit $?"`.
  - See: its flags, and `exit 0`. It asks tmux nothing and writes nothing.
  - If not: the package did not place it; the nix-config session's.
- [ ] **G2. Give your word for the stewards' text**, the agent-mail repository's branch `work/steward-s1-s4` at 128f79b, to the session that lands that repository's steward text. It lands with the real gateway, by your decision. Each steward reads it at its next fresh context.
  - See: after a steward's next fresh context, `grep -h text_version ~/.local/share/agent-deck/conductor/*-steward/steward-state.json` shows `2` for it.
  - If not: that steward has not begun a fresh context yet. Its questions still reach the inbox by the scanner's pass meanwhile. This check is taken from the design's section 12.3 and was not tried; the session that lands the text confirms it.
- [ ] **G3. Hand the fleet's two paragraphs to nix-config**, `docs/fleet-question-instructions.md`, if they are not placed yet. They tell every session when to run `inbox-declare`.

## H. Home Assistant

The whole of it is `homeassistant/README.md` at `<commit>`, steps 1 to 10, on Home Assistant's host, and "Notifications through Home Assistant" in `gateway/README.md`. The by-hand tests of that README's "What John does first" come before the package. What follows is the order for the web mode and the values that are the web mode's own.

- [ ] **H1. The package and its five secrets** (the package's steps 1 to 3 and 5). Copy `homeassistant/packages/agent_inbox.yaml` of `<commit>`, whose `link_re` holds `https://inbox.hera.lan`. In `secrets.yaml`: `agent_inbox_answer_url` is `https://inbox.hera.lan/v1/ha/answer`, `agent_inbox_report_url` is `https://inbox.hera.lan/v1/ha/report`; the webhook's id and the secret are made on Home Assistant's host; the notify action is the iPhone's.
  - See: `grep -n -E 'replace-with|<hera|<iphone' CONFIG_DIR/secrets.yaml` prints nothing, and `grep -n 'link_re:' CONFIG_DIR/packages/agent_inbox.yaml` prints one line, which holds `inbox\.hera\.lan`.
  - If the package's `link_re` still holds `inbox.vulcan.lan`: `<commit>` is from before the name changed. Do not paste it; tell the coordinator. A package with the old name refuses every link the gateway sends.
  - If Home Assistant's configuration is rendered by Vulcan's NixOS module: the edits of steps 1, 3 and 5 are made there, by the Vulcan session and your switch. That is Home Assistant's own configuration, and the one thing of the inbox that may still touch Vulcan's repository.
- [ ] **H2. Home Assistant trusts the name's certificate** (the package's step 4), with Home Assistant's own interpreter and `REQUESTS_CA_BUNDLE` as its service has it: `python3 -c 'import os, socket, ssl; c = ssl.create_default_context(cafile=os.environ["REQUESTS_CA_BUNDLE"]); s = c.wrap_socket(socket.create_connection(("inbox.hera.lan", 443)), server_hostname="inbox.hera.lan"); print(s.version())'`. It ends at hera's nginx, so it needs the vhost of C2 and no gateway behind it.
  - See: `TLSv1.3`. Home Assistant already calls names under your CA, so the root is expected to be in the bundle; this shows it for this name.
  - If `unable to get local issuer certificate`: the bundle lacks your root; the package's step 4 says how to name one that holds it. If the name does not resolve, or the connection is refused or times out: Home Assistant's host does not see B2's record, or does not reach hera's port 443.
- [ ] **H3. Check who can read Home Assistant's files, check the configuration, restart Home Assistant, and try the script by hand** (the package's steps 6 to 8).
  - See: the first call of step 8 puts a quiet notification, `Agent inbox check`, on the phone, and its `clear` removes it.
  - If not: the package's step 8 names each cause.
- [ ] **H4. Set the companion app to open links in Safari**, on the phone. A card's tap opens a page, and the phone's pairing lives in Safari's storage.
  - See: at step J, a tap on a card opens Safari itself.
  - If a tap opens a view inside the companion app: it shows `This browser is not paired.` there, since that view has storage of its own. Change the app's setting for links; if none does it, tell the coordinator.
- [ ] **H5. The webhook's address, in hera's login keychain.** `security add-generic-password -s agent-inbox-ha-webhook -a agent-inbox -T /usr/bin/security -w`, and type the address at the prompt: the scheme, Home Assistant's host, its port where it has one, and `/api/webhook/<the webhook id of H1>`.
  - See: no output.
  - The transport is your choice, and "What John configures" in `gateway/README.md` gives the three: `https` with `ha_webhook_pin`, `https` verified, or `http` with `ha_webhook_http = true`. With a certificate issued by Vulcan's authority, the pinned transport is the one that works: the nix-config session reports that the packaged interpreter, in the agent's bare environment, loads the public roots of the default Nix profile alone, with no Vulcan root among them, so `https` verified does not verify such a certificate. A pin holds only while the certificate keeps its key: where a renewal makes a new key, every post is refused from then until the pin is changed and the gateway restarted.
- [ ] **H6. The notifier's five keys**, added to `~/.local/share/agent-inbox/gateway.toml` together:

  ```toml
  ha_host = "<HA_addr>"
  ha_secret_sha256 = "<64 lowercase hex, from the hashing line of the package's step 9, run on Home Assistant's host>"
  ha_user_id = "<your Home Assistant user id>"
  ha_watch_id = "<the Watch's sourceDeviceID>"
  ha_iphone = "phone"
  ```

  and the pin's line, where H5 chose it. `ha_host` is `<HA_addr>`, Home Assistant's address as hera's nginx sees it, which is Vulcan's address as hera sees it. It is an IPv4 address and nothing else: a call that reaches hera over IPv6 is refused. It is the same address that the vhost's `/v1/ha/` location allows, reported by the nix-config session or measured by you at hera, and confirmed by you. `ha_watch_id = ""` is written where no Watch is told apart. `ha_iphone` is a name, not a device id: the browser paired under the name `phone` at step I1 is the phone, and a later pairing under the same name takes its place with no change here.
  - See: nothing yet; H7 reads the file.
- [ ] **H7. Restart the gateway**, at hera's screen: `launchctl kickstart -k gui/$(id -u)/org.newartisans.agent-inbox`.
  - See: the keychain asks nothing for the new item, or is answered Always Allow and the restart repeated. `gateway.log` shows `server.started`; `launchd.log` stays empty.
  - If `launchd.log` holds a sentence: it names the key or the rule and never the address. Home Assistant's path stays off until step I1 pairs a browser under the name `phone`; it then turns on by itself.

## I. Pairing the phone's Safari and the Mac's browser

Each pairing takes hera's factor twice and is confirmed at hera's terminal. The link is good once, for 5 minutes.

Before I1: the phone's address must be among the vhost's sources (step C1). A phone that is not admitted sees nginx's `403 Forbidden` page in place of `Pair this browser`.

- [ ] **I1. The phone, under the name `phone`.** At hera's terminal: `agent-inbox pair --name phone`. Approve the factor. The terminal shows a QR code and the link `https://inbox.hera.lan/pair#...` on its own line. Open it with the phone's camera, in Safari.
  - See, on the phone: `Pair this browser`, one button. Tap it. The page shows `Confirm on hera:` and six digits.
  - See, at the terminal: `Confirm on phone (web, no roster key): NNN NNN matches? [y/N]`. When the six digits are the phone's, `y`, then the factor again. `paired <device id>` ends it, and the phone shows the stream, its first line reading `Live` and the seconds since the last sync.
  - If the digits differ, or the phone reads `Pairing failed: codes differ`: answer `N`. Another party used the code, or the page is not the one you opened. Run the command again.
  - If the terminal says `no gateway serves ...`: the agent is not running; step D6.
  - If the phone reads `Pairing lapsed: run agent-inbox pair again.`: the confirmation took more than 10 minutes.
- [ ] **I2. The Mac's browser, under another name.** `agent-inbox pair --name "Mac Safari"`, or the browser's own name. Click the link, or paste it into the page's field, which reads `Paste the pairing link from agent-inbox pair on hera.` Use a browser profile with no extension that reads all sites.
  - See: the same two sides, and `paired <device id>`.
  - A second browser paired under the name `phone` becomes the phone: of the active devices that carry the name the newest pairing is the phone, and Home Assistant goes on notifying. So pair another browser under another name, unless it is to take the phone's place.
- [ ] **I3. Read the roster.** `agent-inbox devices`.
  - See: two lines, each `<device id>  active  web  <name>`, one named `phone`.
  - If a line you did not make is there: `agent-inbox revoke <device id>`, and go to section K.

## J. The first real question

- [ ] **J1. Wait for a real session to ask a blocking question**, with the phone locked, or ask one of your sessions to ask you one.
  - See, about 20 s after the question: a card on the phone and on the Watch, with the question and its buttons. It comes later while you are at that session's pane, or touched the page within the last minute.
  - If no card comes within a minute and the page shows the item: on a paired page the first line names what is wrong, as `Notifications down since ...`, cut at the end where it is longer than the screen is wide; on hera, `grep -c ha.post_failed ~/.local/share/agent-inbox/gateway.log` counts refused posts, which are H5's address or transport. Nothing that was in the stream before step I1 ever gets a card; only what arrives after.
- [ ] **J2. Tap the card.**
  - See: Safari opens `https://inbox.hera.lan/item/...` on the question's own screen: its context, the question, and its options.
  - If it reads `This browser is not paired.`: the tap opened another browser or a view of the companion app (H4), or Safari lost its storage. In the second case pair again as in I1, under the same name, and answer `y` when the terminal offers to revoke the older `phone`.
- [ ] **J3. Answer by a tap on an option.**
  - See: a strip with the answer and `Undo`, for 3 seconds, the hold's default. It stands at the top of an item's screen; after an answer given in the phone's list it lies over the foot of the list. Then the strip says how the answer ended, and the item leaves the stream. In the session's pane the answer is typed. The card on the phone and the Watch is withdrawn: replaced by a quiet line and then cleared, as far as iOS clears it.
  - If the strip reads `Answers paused ...`: read the rest of the line. `on hera` is the kill switch (K1); `on router` or `on discussion` is F3; `too many in a short time` is the breaker, cleared at hera with `agent-inbox breaker reset`.
- [ ] **J4. Answer the next question and undo it.** Tap an option, then `Undo` within the 3 seconds.
  - See: nothing is typed in the session's pane, and the item is back in the stream.
- [ ] **J5. Answer one from the Watch**, by a card's button.
  - See: the answer typed in the session's pane, and the card withdrawn.
  - If the card reads `Not sent: hera refused the answer`: Home Assistant's call was refused. Three refusals for the address or the secret within 10 minutes trip the breaker and pause every answer. The cause is `ha_host` against `<HA_addr>`, or the secret's hash; correct `gateway.toml`, restart, and `agent-inbox breaker reset`. Where the address that the vhost's `/v1/ha/` location allows is the wrong one, hera's nginx refuses the call before the gateway sees it; that is the nix-config session's to correct and, on your word, to switch.
- [ ] **J6. Once, with the phone's Wi-Fi off and the tunnel up**, open the page.
  - See: the stream, live.
  - If the name does not resolve: the tunnel's DNS does not answer it; the page works at home meanwhile. If the page is refused with `403`, or the connection is refused: hera's vhost does not admit the tunnel's addresses, or does not listen on the address the tunnel reaches; the nix-config session's, by the request's questions on sources and addresses.

## K. Stopping everything at once, and going back

Each act is yours, at hera's terminal, and each stands alone. Take them in this order when something is wrong.

- [ ] **K1. The kill switch.** `agent-inbox disable`.
  - See: `kill switch on: every write is refused until agent-inbox enable`. From then no answer, reply or message is typed into any session, from a page or from a card. Pages still read, and say `Answers paused on hera`. It lasts across restarts and reads no `gateway.toml`.
  - If the command cannot run: `touch ~/.local/share/agent-inbox/WRITES-DISABLED` does the same, unrecorded.
- [ ] **K2. Revoke devices.** `agent-inbox devices`, then `agent-inbox revoke <device id>` for each, with no factor.
  - See: `revoked <device id>`. That browser's signatures are refused at once and its open stream ends within 15 s. Revoking the last active device named `phone` also turns Home Assistant's path off.
- [ ] **K3. Unload the agent, so that it stays stopped.** `launchctl bootout gui/$(id -u)/org.newartisans.agent-inbox`, then `launchctl disable gui/$(id -u)/org.newartisans.agent-inbox`.
  - See: `lsof -nP -iTCP:7443 -sTCP:LISTEN` prints nothing, and the name answers 502. A later switch of hera loads a managed agent again unless the agent's option is turned off in nix-config; ask the nix-config session for that change, or roll back (K4).
- [ ] **K4. Roll back the switch of hera**, by your usual rollback to the generation before D6, when the package itself is at fault.
  - See: no agent `org.newartisans.agent-inbox` in `launchctl print gui/$(id -u)`. The state directory, the keychain items and `gateway.toml` stay as they are, and a later switch finds them.
  - The vhost on hera, switched in at C2, stays through this rollback: with no gateway it answers 502 and opens nothing. To take the name down as well, roll back to the generation before C2, or ask the nix-config session to take the vhost out and, on your word, to switch. Home Assistant's package may stay: its calls are refused or unanswered, and each tap ends in `Not sent`.
- [ ] **K5. To resume**: the switch again, which the nix-config session makes on your word, or `launchctl enable gui/$(id -u)/org.newartisans.agent-inbox` and that switch; then, once `gateway.log` shows `server.started`, `agent-inbox enable`.

If hera's nginx or your CA is what is suspected, the order is the design's, read with hera's nginx where the design says Vulcan: fix it, revoke every device (K2), clear the site's data in each browser, and pair again.

The director's line has a rollback of its own, in the director's record. One part of it has an order that matters: before the handover is reverted, the gateway is stopped by K1 and K3 and stays stopped until its copy is approved again at the reverted commit (`gateway/README.md`, "Rolling back").

## What is not in the app yet

At first use the app has:

- pairing;
- the stream of items, and an item's screen;
- answering: by a button, by a key (a digit, Y, N or E on the selected row; on a risky or protected item a key arms the answer and Return confirms it), and on the phone by a swipe; Reply, and a steward's condition; No then chat is off, and the app does not offer it, until a later change of the director's line enables it (section F);
- Undo, for the answer's hold, 3 seconds;
- the review of unsent answers: an answer given while hera cannot be reached waits on the device and goes by itself once hera answers again, within 10 minutes of its tap; an older one waits under `Not sent` for your Send or Discard;
- Positron text shown on demand and never stored;
- the chat with a session (the phase W3). A chat is an item of the stream: its row, tagged `CHAT`, opens it, and so does `Chat` on a row, by its button, its menu or the trailing swipe, where it types nothing into the session. From an item, `Chat` on its bar opens the session's chat where hera offers it, and where that is a held write its Undo brings you back to the item; `Chat with the session`, in the item's menu, opens it for an item that is no chat and whose asker has a session. No then chat is off, and the app does not offer it (section F);
- reading a chat: its messages stand oldest first, read from hera when the screen shows the chat, 200 at a time, with the earlier ones as you scroll to the top; they are kept in the page's memory and in no store. The chat opens at the agent's first unread message, or at its end; an older long message of the agent's is folded under `Show more`; and a list you have scrolled back stays where you read while messages join. A chat opened while hera cannot be reached shows no message, reads `Offline: opens when hera answers` under its composer, and sends nothing until hera answers;
- writing in a chat: the composer under the list, of one to six rows, where Return begins a new line and Send, Cmd-Return or Ctrl-Return sends; and hera's chips, where hera offers them, short answers to the agent's newest question that go at a tap. A message sent stands in the list in its hold, the strip reads `Message to <title>` with its `Undo` for the hold's 3 seconds, and Undo puts the words back into the composer; after the hold hera's delivery line stands under the message, with `Send again` where hera held the message and offers that. Half-written words of a personal chat are stored on the device and return when the chat opens again. Under the composer, `Done for now` closes the chat until the agent writes again, and a chat that takes no text says why under `Answer in the pane`;
- a message that was not sent: while hera cannot be reached, a message to a personal chat waits on the device under `Queued: sends when hera answers` and goes by itself once hera answers, within 10 minutes of its tap; an older one comes back to the chat's composer for your Send. A message that could not be sent and does not wait stays in the composer under `Not sent` with its `Send`: Send sends the same message again, and hera takes it once. A chat has no Discard: clear the words from the composer to drop them;
- the questions pinned over a chat: the open questions of the chat's session stand over the composer, each on the panel that an item's screen gives it, collapsed while you write. A press on an option answers at once, a risky or protected question's too, and no key answers a pinned question. Reply, `Chat` where it is a held write, Pane and the new version of a question that changed are offered there; `More options`, Drop, `Not a question`, and a steward's Reply with a condition and its More stay on the item's own screen, opened from its row, and a question of more than four options shows four of them there;
- a Positron session's chat: its screen and the page are titled `Positron item`. Its messages are read from hera when the page shows the chat, are held in the page's memory alone, and go whenever the page is hidden and after ten minutes without input; they are read again once the page may show them. By your decision, your own half-typed words for a Positron chat stay in the page's memory while the page is hidden, are never stored, and are lost at a reload or when the chat's screen closes. No message of a Positron chat waits on the device: one that could not be sent stays in the composer under `Not sent` with its `Send`;
- the Fleet (the phase W4): a screen of its own, under `Fleet` in the navigation. Under the page's first line stands the Fleet's own line, one line, cut at its end where it is longer than the screen is wide. Its parts, each only while it holds: `as of <time>` once the list is old; hera's name with the number of sessions it lists, `<host> <n>`; `remotes <n>`, the other hosts' sessions together; `<host> unreachable <age>`; `mail paused on <host>`; and the line of a reader of the fleet's that failed, as `Topics unreadable: agent-mail channels failed`. Under it one more line has its room, `Hidden while this page is idle` once the page has let its text go after ten minutes without input, or `Nothing to show while hera is unreachable`; then the field `Search`;
- the Fleet's sections: `Needs you <n>`, the sessions that wait on you, the one longest without activity first; `Stewards and conductors`; `Topics`; each of the three drawn only while it holds a row; and the sessions under a heading for each host, a host's stopped sessions in a group headed `Stopped` with their number, which opens at a press. A session that needs you stands under `Needs you` and not again under its host. Under a host's heading a line says `unreachable since <time>`, or `<n> archived`, where that holds;
- a row of the Fleet: a session's row shows its word, one of `Needs you`, `Working`, `Idle`, `Paused`, `Limited`, `Stale`, `Error`, `Unreachable` and `Stopped`; its title, with `director`, `steward` or `conductor` where it has that role; hera's reason as hera wrote it; its last line, `doing: <what it does>` or `said <time> "<the first line of its last response>"`; its host; and the time since its last activity. hera is asked for the last lines of the rows on screen alone. A press on a row opens its screen: a session's detail, a steward's or a topic;
- the table that sorts, and the search: in a window from 700 CSS pixels wide, where a detail stands beside the list, the heads `Status`, `Host` and `Last activity` sort the sessions under the hosts: by status as one run, the most urgent word first and `Stopped` last; by last activity as one run, the newest first; by host under their hosts again. A phone's one column has no sort. From 1,100 the sidebar holds four entries under Fleet, `Needs you`, `Stewards and conductors`, `Topics` and `Hosts`, each of which brings its section into view. `Search` keeps the sessions whose title, host or word holds your words, the stewards and conductors by name and topic, and the topics by name; it reads no reason and no last line, and its words live in the page's memory alone;
- grey rows: what is old is drawn grey and says `as of <time>`, never by a colour alone. A value turns grey once its source is three of its periods old. Every session of a host whose listing fails is grey from the snapshot that says so, its last line with it. And once the page has read no snapshot for 90 seconds, as while hera cannot be reached, every row is grey and the Fleet's line begins `as of <time>`. The page asks hera for the snapshot when a screen of the fleet opens, every 30 seconds while one is shown, and at each return to the front;
- a session's detail, opened from its row and from the header of an item that the session asks: its word and reason, its host and the time since its last activity; under `Doing`, what it does; under `Open items`, its open questions; and its last response under `Last response <time>`, or `No last response`. At its foot stand `Pane` and `Chat`. The detail is read from hera when it is shown, every 30 seconds, and when its row changes;
- a session's open questions answered on its detail: each open item stands in a card, on the panel that an item's screen gives it. A press on an option answers at once, a risky or protected question's too, with the strip and its `Undo` as anywhere; no key answers on a detail. A notice's `Next`, `Reply` where it is the one-line sheet, `Pane` and the new version of a question that changed are offered there; `More options`, Drop, `Not a question`, a held Chat, and a steward's Reply with a condition and its More stay on the item's own screen, which the panel's title opens. A detail's controls wait three tenths of a second after the detail changed, as an item's options do;
- a steward's detail, opened from its row and from the header of a question that the steward asks: under `Status`, its topic, its session's word and reason, and its STATUS line; then `Purpose`; `Open questions`, each answered on its panel as on a session's detail; `Members`; `Decisions`; and `Digest`. The button `Digest` has hera type a digest request into the steward's session: it is a held write, the strip names `Digest` and the steward with its `Undo` for the hold's 3 seconds, and the answer comes in the steward's chat. `Read DIGEST.md` asks hera for the file's text and shows it; hera reads no DIGEST.md before that press, and a steward that has none reads `No DIGEST.md`. At its foot stands `Chat`; a steward has no Pane;
- a topic, opened from its row: under the topic's name, with its `+`, stand `Purpose`, the topic's purpose as agent-mail lists it, then its posts in 7 days, its newest post and its members; under `Subscribers listed`, the names agent-mail lists; and its steward as a button, `Steward <name>`, which opens that steward's detail, or the line `No steward`;
- Chat with any listed session: `Chat` at a detail's foot, or the key C, asks hera for that session's chat and opens it as an item, the chat of the phase W3; opening it types nothing into the session. Where hera refuses, its line stands on the page's notice, and a steward or conductor that has no session reads `Chat with this session in the pane for now.`;
- the pane: `Pane`, on a session's detail, on an item or in a chat, or the key P, shows the session's pane as hera captured it, under `as of <time>` of the capture. It is read again 2 seconds after each answer while the screen shows it, and it is never written: the screen has no field. The box scrolls both ways in itself, opens at its foot and follows the text down only while it stands there, and the pill `Latest` brings it back. It draws the pane's last 1,000 lines, 1,000 characters of each; a hidden page reads nothing;
- one pane view for the device: one view reads a pane at a time. A second window draws `The pane is open in another window.` with `Show it here`, which moves the reading to that window, and the first window then reads the line. A window that draws the line never takes the pane by itself, though the window that read has gone: press `Show it here`;
- `Copy`, on the pane's bar: it puts on the clipboard the command that attaches a terminal to the session, `agent-deck session attach <id>` for a session on hera and `ssh -t <host> agent-deck session attach <id>` for one on any other host. It is drawn off until the page knows the session's host;
- what is kept of the fleet: nothing, in any store. The snapshot, a detail, a DIGEST.md's text and a pane's text live in the page's memory alone, every session's alike, and go whenever the page is hidden and after ten minutes without input; they are read again once the page may show them. So a Positron session's pane text is held only by the one view that shows it, while it shows it, and is never stored. An entry of the browser's history holds a session's id and no title, and while the session of a detail or a pane is a Positron one, or is not yet known to be none, the page is titled `Positron item`;
- the inspector: in a window at least 1,436 CSS pixels wide, on the Inbox and on an item, the key I and the button `Inspector` in the detail's bar show and hide a fourth pane. It shows the item's status line at once and, once the selection has rested on that item for a second, its session's word and reason, its last response and its pane, so that J and K through the stream ask hera for no session they only passed. Beside a chat the button stands in the chat's bar and the key does nothing. While the detail shows that very session's pane the inspector draws none. It is not offered beside the Fleet;
- the keys of the Fleet: J and K, or the arrows, move over the rows; Return and O open the selected row; C and P are the chat and the pane of the session you read on a detail, or else of the selected session's row; Z undoes; and Escape goes back. In the search Escape is the search's: it first clears the words, then leaves the field, and only outside the field goes back. O, C and P, and Return while no control has the focus, act only on a selected row that you can see: on a row scrolled out of view the first press brings it back, selected, and the next press acts. While a pane's box has the focus, the arrows and Space are left to the browser, to scroll the box, and move no row;
- Home Assistant's cards on the phone and the Watch, with their buttons and a tap that opens the item in the browser.

These arrive in later updates, each with the phase that brings it:

- the history and its search (W5);
- Health's screen (W5);
- Settings beyond the theme (W5): the theme can be chosen, and the hold stays at its default, 3 seconds;
- the keys `/`, `?` and `G` and the command palette (W5);
- the installed Home Screen app and its offline rules (W5): until then the phone's client is Safari, and nothing is added to the Home Screen;
- web push in a browser (W5): until then the Mac gets no notification, and the phone and the Watch get Home Assistant's;
- the client-side answer journal and the device alarms;
- the parity pass (W7), which settles what the reviews of the stream, of answering and of the chat parked, and now also what the fleet's reviews parked; what of it you can meet is named below and under "What you give up for now".

How the pages behave, as they were built:

- **The waits.** So that a second press never answers a question other than the one you saw, controls wait after the page changes. After the list changes, a row's own buttons wait half a second. A row whose question changed waits one second. An item's options wait three tenths of a second after the item is drawn or changes. A control that waits is drawn disabled, a press inside a wait does nothing, and you simply press again. With a mouse, a row's button also acts only once the pointer has moved over that row since it came to its place.
- **More than three options.** Such a row shows its first three answers and `More options`, which opens the item, where all of them are.
- **Undo on the phone lies over the foot of the list**, by your decision of 2026-11-18. For its few seconds it can stand over the last row; the list scrolls clear of it. A press on the strip is the strip's and reaches no row.
- **One line each for the list's heading and the freshness line.** Words longer than the screen is wide are cut at the end.
- **A failed pairing's line lies over the top of the list** until the page is shown again.
- **With the phone on its side**, an item's options stand under a room of fixed height that holds the Undo strip, so the strip moves no option.

Three things of the packaging brief are not done by the nix-config session either, as of its report of 2026-11-17:

- the refresh LaunchAgent (the brief's section 9), which is the native app's and is not packaged;
- the fleet's two paragraphs, F1a and F1b of `docs/fleet-question-instructions.md` (the brief's section 5), which that session has not placed in the fleet's instructions: step G3 is still yours;
- the harnesses' write permission for `inbox-declare` (the brief's section 5): that session has changed no harness's settings to allow writes to `~/.local/state/agent-inbox/`, and a harness that denies writes outside its project makes every declaration exit 4.

## What you give up for now

- **A copied browser key's use is not shown to you by the page.** Each browser holds one signing key that no script of the page can read, but a process that reads the browser's profile directory may copy it. The answer journal, which compares the answers hera attributes to a device with the ones that device signed, and the alarm for a device you did not pair, are not in the client yet. Until that update, an answer given with a copied key appears in no page as a warning. A browser profile on hera is within reach of every agent that runs as you there, so a browser on hera is the case this matters for most. The roster is read at the terminal meanwhile: `agent-inbox devices`.
- **No Health screen.** The gateway's state is read at hera: `gateway.log`, `launchd.log`, and the checks of section E. The page's first line still says live or offline, and names paused answers and failed notifications. That line and the list's heading are cut to one line, and until Health is built the page shows the cut words whole nowhere.
- **Large type on an upright phone can still move an item's options.** At the large type size, with the phone held upright, a notice or a failed pairing's line that comes or goes above an item moves its options down or up. It is parked for the parity pass (W7). Both lines are rare: when one comes or goes, wait for it before you press.
- **A press aimed at Undo as the hold ends.** On the phone's list the strip lies over a row, and a press that arrives just as the strip's Undo goes may land on that row. It is parked for the parity pass (W7). Press Undo early in its 3 seconds.
- **hera allows a device 30 whole reads of items a minute.** A brisk pass can spend them (an item opened costs one or two, each step by Next one, each question pinned over a chat one, and the list's fetch of Positron text is paid from the same 30); a read that hera then refuses is asked once more after hera's wait, and you see only a delay. Where the second try is refused too, the notice line shows hera's own words for 2 seconds, `Too many requests: wait 2 s.` (the number is hera's wait, 1 or 2), and the item shows without its context: wait a few seconds and open it again.
- **Next pressed too soon can leave an item without its context.** Where you press Next while the read of the next item still waits out hera's refusal, and hera refuses it again, the item is shown without its context, with hera's line for 2 seconds, and is not read again by itself. Press `Previous item` and then `Next item`; it is parked for the parity pass (W7), to be weighed with the question of the limit's number, which is kept for you.
- **A link refused for the rate reads as offline.** A link to an item whose read hera refuses twice for the rate shows `Offline: that item opens when hera answers.` though hera is reached. Open the link again after a few seconds; the wording is parked for the parity pass (W7).
- **The connection's line can stand where `Not sent` with its `Send` would.** When a message that waited leaves the queue unsent while hera is not heard, the line under the chat's composer can be the connection's, such as `Offline` with `last synced <time>`, until hera answers, and `Not sent` with its `Send` shows then. The words stand in the composer throughout, and Send sends them.
- **Undo after a Positron chat's screen has closed gives no words back.** An Undo pressed on a message to a Positron chat once that chat's screen has closed discards the message's words without a sign: hera drops the message, nothing is typed into the session and nothing is stored, as your decision has such words go when the screen closes. Press Undo while the chat's screen is open; whether that Undo should give the words back at your return is a question kept for you at the parity pass (W7).
- **A screen pushed over a Positron chat takes its half-typed words.** Pane, pressed in a chat, pushes the session's pane over it, as every screen of the fleet that is pushed over a chat does, and the chat is made anew at the return: a Positron chat's half-typed words are gone, as your decision allows, and a personal chat's draft returns. Send your words before you press Pane in a Positron chat; it is parked for the parity pass (W7).
- **A chat open in two windows.** Where a message that one window queued was sent by another window and undone there, the line `Not sent` with its `Send` of another text kept in the composer is cleared as the undone message is let go: no word is lost and nothing is typed twice, and Send still sends what the composer holds. It is parked for the parity pass (W7) with the other two-window matters; write to a chat from one window at a time.
- **Questions pinned over a chat on a short screen.** The pinned panels scroll in a region of their own above the composer, and in a short window (measured at 390 by 480) that region is lower than one option of two lines, so that no such option shows whole. Scroll inside the region to reach the options; the room it is left is a number for you to tune on your phone, parked for the parity pass (W7).
- **Copy on a pane says nothing.** `Copy` puts the attach command on the clipboard and shows no word, whether the browser took the copy or refused it. Paste to see what you have. A word for it is yours to give: `Copied` and `Could not copy.` are proposed, and neither is built.
- **No inspector in a window narrower than 1,436 pixels.** Between 1,100 and 1,435 CSS pixels wide the page has its three panes, no `Inspector` button, and the key I is the browser's; a switch left on brings the inspector back with the width. Widen the window. The number keeps the detail beside the inspector as wide as a phone; it is a call made for you, and yours to change.
- **hera's own sessions can read grey for up to 30 seconds after hera returns.** When hera's gateway answers again after a stop, the page's first read of the fleet can come before hera has listed its sessions anew, and their rows then read grey, `as of` the stop, until the page's next read. Wait for it, 30 seconds at the most. It is parked for the parity pass (W7).
- **One Digest for a steward at a time, in one window.** While a Digest of this window's is on its way or in its hold, `Digest` is drawn waiting and a second press sends nothing; a Digest that was undone while its request was out, and whose reply was lost, keeps the button waiting until a later sync with hera, and no second Digest can be sent meanwhile (parked for the parity pass, W7). A second window or device is not held by this: a Digest pressed there as well is one more post in the steward's chat, parked for the gateway.
- **Digest is on the steward's detail only.** A steward's row of the Fleet's list has no `Digest` button: open the steward's detail and press `Digest` there. It is a call made for you, and yours to reverse.
- **The inspector can name the previous session for one frame.** For one drawing after an item opens, the inspector still shows the session of the stream's selected row, and then the item's own. Nothing is asked of you; it is parked for the parity pass (W7).
- **An arrow key in a focused pane box, in Safari.** With the focus in a pane's box the page leaves the arrows and Space to the browser. The test browser's Chromium then scrolls the box by an arrow; its WebKit does not, and scrolls it by Shift-Space and Page Up. A look of yours in Safari settles what Safari does; use Shift-Space or Page Up there meanwhile.
- **A pane opened within a second of another window's last read of a pane.** hera gives a device one capture of a pane a second, and a window cannot know when another window last read, so that first read may be refused once. You see no line for it, only the pane's text about a second late. It is parked for the parity pass (W7).
- **A Positron session's detail spends whole reads.** Each open item of a Positron session costs one of the device's 30 whole reads a minute at each opening of its detail, and again after the page was hidden or idle; a personal item on a detail costs none. Stepping through several such details can bring `Too many requests: wait 2 s.`: wait a few seconds and open the detail again; it is parked for the parity pass (W7).
- **The Fleet's entry of the navigation does nothing over a detail.** While a session's detail, a steward's, a topic or a pane stands on the Fleet, a press on `Fleet` in the navigation changes nothing. Go back by Back or Escape; it is parked for the update that brings the keys (W5).
- **The Fleet's list can lose its place when the page was hidden.** After the page was hidden, as at a switch of tabs, the list is read anew and its scroll place is not kept. The selected row is kept, and Back from a detail returns to it; scroll to your place otherwise. It is parked for the parity pass (W7).
- **A pane's screen does not name its session.** Its heading reads `Pane` alone: it is the pane of the session whose row, item, chat or detail you opened it from. A name there is parked for the parity pass (W7), brought forward by your word.
- **An empty pane or detail after ten idle minutes.** After ten minutes without input the Fleet's list says `Hidden while this page is idle`; a pane, a session's detail, a steward's and the inspector stand empty and show no such line. Any key or pointer in the window brings the text back; the line there is parked for the parity pass (W7).
- **Back steps through every detail you opened.** Beside a detail, each row of the Fleet that you open is an entry of the browser's history, as each row of the Inbox is, so Back returns through them one by one. It is a call made for you, and yours to reverse.
- **No history.** An item that is answered leaves the stream, and the app cannot show it again until the history arrives. The session's pane holds what was typed.
- **No notification on the Mac.**
- **Home Assistant's calls are taken over IPv4 only.** `ha_host` in `gateway.toml` is `<HA_addr>`, Vulcan's address as hera sees it, and an IPv4 address. A tap on a card's button that reaches hera over IPv6 is refused (H6, J5).
- **A Home Assistant package pasted for the old origin gives no notifications.** A package whose `link_re` holds `inbox.vulcan.lan` refuses every notification the gateway sends. Paste the package of `<commit>` again, which holds `inbox.hera.lan` (H1), and restart Home Assistant (H3).
- **The phone's Safari may lose its pairing.** Safari removes a site's stored data after about a week without a visit. The page then reads `This browser is not paired.`, and a card's tap lands there. Pair again under the name `phone` (I1); nothing else changes.

What the web app gives up for good, against the native app, is in the design's section 1: Secure Enclave keys and Face ID on roster acts, the pinned certificate, opening an installed app from a Home Assistant notification, haptics, shake to undo and background refresh.

## After each later update

A new version of the page reaches you in three acts, and only the second and third are yours:

1. The coordinator names a new commit, and the nix-config session pins and builds it.
2. You give the nix-config session your word, in its own session, and it publishes and switches hera. The agent's command waits on the bundle's store path, so the gateway restarts on the new bundle: a hold still pending at that moment is dropped as `Not sent: gateway restarted`, and open pages read offline for some seconds.
3. You reload each open page. Check E3 shows that the new bundle is the one served.

Nothing else is asked of you, unless the update's own note says one of these:

- **The store's version rose.** The step is one-way: a rollback of hera to the generation before it leaves the gateway refusing its store. To keep a way back, stop the agent (K3) and copy `inbox.sqlite3`, with `inbox.sqlite3-wal` and `inbox.sqlite3-shm` where they stand, aside before the switch.
- **The Home Assistant package changed.** Paste it again and restart Home Assistant (H1, H3).
- **The director's line moved.** F1 to F3 again, in that order, the approval only after the director's reload and only on a package whose commit holds the gateway's side of that line.
- **Web push arrives.** `agent-inbox vapid new`; the key into the keychain item `agent-inbox-vapid-key`, made as H5's is; `push_contact = "mailto:<John's address>"` in `gateway.toml`, by your own hand; a restart; then the control in each browser's Settings. Web push stays off, and everything else works, while that key is absent.
- **A new key of `gateway.toml`.** The note names it and its form; the gateway reads the file at its next start.
