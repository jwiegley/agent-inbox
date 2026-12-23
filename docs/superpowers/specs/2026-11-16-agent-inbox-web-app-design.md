# The agent inbox as a web app: design

*Written 2026-11-16 for John and for the builder, and revised the same day for the builder's six questions; checked against the repository at main 30793d9. Its sources are kept at the tag `native-final`, in `docs/superpowers/research/2026-11-16-web/`: `web-app-decisions.md` (John's J13 to J20 and the coordinator's D1 to D11), `web-client-recon.md` ("the recon") and `builder-check.md` (the six questions that D12 to D17 answer). What it takes from the survey of how `*.vulcan.lan` names are served is Appendix A, so that the document stands alone in the repository. It replaces the client and its edges; the product is the one the approved design describes (`2026-11-07-agent-inbox-design.md`, "the design"; `2026-11-07-agent-inbox-contracts.md`, "the contracts", whose sections are C0.1, C6.2 and so on).*

*Note of 2026-11-18. John decided that day (J39) that production is one proxy: a virtual host of hera's own nginx under `https://inbox.hera.lan`, with staging at `https://inbox-dev.hera.lan`, and no vhost on Vulcan. Wherever this document says `inbox.vulcan.lan`, `inbox-dev.vulcan.lan`, two hops, or Vulcan's nginx as part of the path, that decision stands in its place. What is true now is in the contracts' C0.7, in `gateway/README.md` under "The web mode", and in `docs/requests/2026-11-18-production-vhost-hera.md`. The text below is left as it was written.*

*Note of 2026-12-11. The five steps of section 14 are carried out. Steps 1 and 2: the tag `native-final` and the branch `archive/native` hold the last commit with the native code, and `main` holds no `app/`, no `tools/agent_inbox_refresh.py` and no LaunchAgent of it. Step 3: the gateway holds what step 3 names no more; `listen` has the one value `loopback`, and the keys `lan`, `wg` and `app_repo` are refused as unlisted. Its store stays at version 12, and so keeps, unwritten, the table and the columns that the refresh, the roster key and the rekey used; and a device still reads in the roster with the fields those had (the contracts' C6.5). Step 4: the contracts list what is retired at their head. Step 5: the design of 2026-11-07 carries its note. The native app's files that this document names, under the repository's `app/` (and so under `core/`, as the Marks below define it), and the refresh tool are read at that tag. So are the port's records that sections 7.1, 13 and 14 name, the ledger `test/PORT-LEDGER.md` and the table of the native runbooks' rows: no test of `main` reads either (J214). The text below is left as it was written.*

**Marks.** **John**: his decision, by its number. **Call**: the coordinator's, D1 to D17, his to reverse. **Drafter**: a call made here to close a gap, E1 to E28, listed in section 16, his to reverse. A sentence with no mark states a fact and cites it. "(browser fact)" marks a statement about browsers that no file of the repository proves; section 13's spikes name the ones the design leans on. Paths: `gw/` is `gateway/agent_inbox/`, `core/` is `app/AgentInboxCore/Sources/AgentInboxCore/`. Nothing was run to write this, and no network was used.

## 1. In short

- One web client, TypeScript and Preact, served by the gateway itself at `https://inbox.vulcan.lan`, replaces the iPhone, iPad and Mac apps (J13, J14, J15). The phone opens it in Safari or from the Home Screen; the Mac in a tab or from the Dock.
- The gateway's item pipeline, its API, its request signatures, its undo hold, the director's part and the Home Assistant notifier stay as they are. What changes on the server is its edge: a plain loopback listener behind two nginx hops, static files with security headers, a `web` kind of device, the pairing link, the notification's link, limits keyed for a proxy, and web push.
- Each browser holds one non-extractable signing key. It is paired by a link printed at hera's terminal after the factor, and confirmed there by the six-digit code (J19). Approval, revocation and the breaker's reset are the terminal's alone; no browser approves another.
- The page holds a key that answers as John and draws text that agents wrote. So nothing an agent wrote is ever markup, the page loads nothing from any other origin, and a content security policy with Trusted Types enforces both in the browser (D4).
- Notifications go two ways (J16): Home Assistant to the phone and the Watch, unchanged but for the link; web push, end-to-end encrypted, to any browser where John turns it on. One policy decides; each carrier delivers, and fails, by itself (D13).
- Everything the native app did is built before first use, then one switch-over (J17). Until then John's devices meet a staging origin, `https://inbox-dev.vulcan.lan`, which fronts the development gateway and its fixture fleet from the first phase (D12): a real iPhone is in the work from W2, not first at the parity pass. The native code stays on main as the reference until the parity pass, then leaves for a tagged archive (J20).
- What John gives up, stated once: Secure Enclave keys and Face ID on roster acts; the pinned certificate; opening the installed app from a Home Assistant notification on the phone (the link opens the browser); swipe haptics, shake to undo and background refresh.
- What joins the trusted base: Vulcan's nginx and CA. A proxy cannot forge a signed request, but whoever can serve a page under the name can make John's own browser sign. Section 6.3 says so plainly.
- Twenty-eight gaps in the decisions are closed in section 16 as the drafter's calls E1 to E28, each his to reverse. Three things are left for John there: which client is the phone's daily one, the contact address the push services see, and section 6.3's fourth row, to read before the switch-over.

## 2. Intent, goals, non-goals, anti-goals

**Intent.** "This way we don't have to develop and debug two different things" (John, J13). The native client cost a second language, a seven-day signing cycle, a refresh job, Developer Mode on his devices and a build key on hera (design 14.3, 14.4). A page served by the gateway removes all five and is updated by a reload.

**Goals**
- W-G1. The same product behaviour: the stream, the kinds, the item screen, answers with the undo, chats, the dashboard, history, health, notifications. The design's sections 4 to 10 and 15 stand, read with "the page" for "the app".
- W-G2. One code base for every screen size, with no native wrapper.
- W-G3. The safety rules carry over without loss: an answer is bound to what was drawn (the display digest), a chat reply to what the chat showed (the handover), and Positron text is never stored.
- W-G4. The page is a hard target: agent-written text cannot execute, and the claim is checked by tests and by the browser.
- W-G5. Full parity before first use (J17), proved by the native runbooks' rows run against the development gateway, and by John's own devices against staging (D12).

**Non-goals** (Call, D10): a native wrapper; a Watch app; more than one user; exposure to the internet; reading history offline beyond the last sync's cache. Also not in the first version: answering from a web push notification's buttons (D8).

**Anti-goals.** Any one of these makes the work a failure even if it runs:
- A reply typed under a question other than the one shown (section 7.7).
- Agent-written text executing in the page that holds the key (section 6).
- A second code base creeping back: a wrapper, a per-platform fork, or logic that re-makes a rule the server owns (D6).
- A request to any origin but the page's own.
- Text of a Positron item or session (a title, an ask, an option, a context, a command, a message, pane text) in IndexedDB, the service worker's cache, a URL, a page title, `history.state` or a notification. An identifier is not text; section 8 says which identifiers a browser may keep (D17).
- A service worker that signs, calls `/v1/` or caches an API response.

## 3. What stays exactly as it is

- **The gateway's pipeline**: readers, sanitizer, shaper and risk rules, the item store and event log, the withdrawal engine, the executors and the persisted hold, receipts, the audit chain, health and reconciliation, the kill switch, the write breaker's trips, the router copy with its review and approval (recon section 6, "Must stay").
- **The director's part and the stewards'**: R1, R2, R6, R8, S1 to S5, the launcher and the approved copy. Nothing here touches the conductor repository.
- **The signature scheme and its verification**: `gw/sigs.py` whole; the order of checks in `gw/api/app.py:369-395`. WebCrypto produces what `verify_raw` takes: ECDSA P-256 over SHA-256 as raw `r||s` (`gw/sigs.py:104-116`; recon section 2).
- **The API's calls**: every signed call that is not native-only (recon section 3's table less `GET /v1/builds`, `POST /v1/builds/approve`, `POST /v1/refresh` and the three roster calls), with their bodies, refusals and paced reads.
- **The contracts' sections that do not change**: C0.2, C0.3, C0.4, C0.6; C1.3 to C1.8; C2.1, C2.2, C2.3, C2.6; C3.3, C3.4, C3.7, C3.8; C4.1, C4.2, C4.3, C4.5; C5 whole; C7.4; C8 whole; C11.0, C11.2 to C11.6, C11.9 to C11.11; vectors D1 to D3, S1, A1. Changed less than their neighbours, and named here so that nobody takes them for untouched: C1.1 and C1.2 gain one value of `notified.result` (10.3); C3.2 gains the read by tag (5.6 row 17); C7.5, C7.8 and C7.9 keep every rule they hold for Home Assistant as the only carrier and gain 10.3's carrier rules.
- **Home Assistant's notifier**: the webhook, the fixed script, buttons, nonces, the intake's checks H1 and H3 to H6, the policy and the daily count. Four things change: the link, the platform rule and where the intake's source address is read (10.1), and that its sender becomes one of two carriers (10.3), which alters nothing while it is the only one.
- **`tools/inbox-declare`, the fleet's question instructions, the development fleet** and its stand-ins.

## 4. The system as it will run

*Amended 2026-11-18.* **John** decided on 2026-11-18 that the service runs on hera and is reached by a virtual host there: "I want the agent-inbox service to run here on Hera, not on Vulcan, so it would be accessible using a virtual host here, such as https://inbox.hera.lan." So production is one proxy and not the two that this section draws: a virtual host `inbox.hera.lan` on hera's own nginx, which ends the browser's TLS, in front of the gateway on hera's loopback, and no proxy on Vulcan. The page's origin in production is `https://inbox.hera.lan`, staging's name is `inbox-dev.hera.lan`, and Home Assistant, which runs on Vulcan, calls `https://inbox.hera.lan/v1/ha/...` itself, so that hera's nginx sees Home Assistant's machine as its own peer. Wherever this section, section 5.6's rows 1 and 6, which hold `forwarders` and Vulcan's address, and Appendix A say what Vulcan's nginx does for the name, they now read of hera's nginx alone: `forwarders` is the empty list in production, the last entry of `X-Forwarded-For`, hera's nginx's word on its own peer, is the client, and `ha_host` is Home Assistant's address as hera's nginx sees it. A further proxy in front of hera's nginx remains possible and is what `forwarders` names, and for such a set-up the section reads as written. The contracts' C0.7, C7.3 and C7.6 state the rule as it now stands; nothing else below is rewritten.

```
 browser (Safari, Chrome; a tab or an installed app)
    |  HTTPS, TLS by John's root CA
    |  inbox.vulcan.lan (production)        inbox-dev.vulcan.lan (staging)
    v
 Vulcan: nginx, a vhost for each name                (Vulcan's repository)
    |  HTTPS to hera.lan, on <P_route> or <P_route_dev>, verified against the
    |  Vulcan CA, Host: hera.lan, as hera-llm-proxy does (Appendix A.3)
    v
 hera: root nginx (the omlxProxy module), a route for each name, each on a
    |  port of its own (Appendix A.4)                 (nix-config)
    |  plain HTTP
    v
 hera: the gateway, 127.0.0.1:<P_gw>          the development gateway,
       loopback only                          127.0.0.1:7444, and its fleet
       serves /            the client's files, unsigned
              /pair        the same page; the pairing screen
              /v1/pair     signed by the new key
              /v1/...      signed by a paired device's key
              /v1/ha/...   Home Assistant's secret, from its host alone
    |
    +--> Home Assistant's webhook (outbound, as today)
    +--> the push services (outbound HTTPS, allow-listed hosts)
```

The three ports are the packaging session's to choose; 7443 stays the gateway's default (`gw/config.py:18`). One origin serves the page and the API (Call, D1), so there is no CORS, no cookie and no second origin.

**Staging** (Call, D12). From W0 a second name, `https://inbox-dev.vulcan.lan`, fronts the development gateway and its fixture fleet through the same two hops: a second vhost on Vulcan, a second route on hera, the development gateway on its loopback port. A separate name is a separate origin, with its own pairings, its own HSTS, its own service worker and its own push subscriptions, so nothing of staging has to be undone at the switch-over. It serves nothing of John's sessions: the development gateway reaches the fixture fleet alone and takes no factor (C4.6). It is up while the build session runs `agent-inbox --env dev serve` on hera, and its vhost answers 502 otherwise. Its `/v1/ha/` location is refused to every address, since the fleet's fake Home Assistant posts to the gateway on loopback.

**What each hop must preserve.** Each row is a line of the runbook's check after a name's two nginx entries are switched in, staging's first.

| Requirement | Why | How |
|---|---|---|
| The request target passes byte for byte | the signature covers the raw path and raw query (`gw/api/app.py:438-450`; C4.2) | `proxy_pass` with no URI part on both hops. On hera a route with a port of its own, which the module proxies unmodified (A.4), never a path prefix, which it rewrites |
| The three signature headers and the body pass untouched | C4.1 | nginx's default |
| The stream is not buffered and not cut | C2.4: a frame at once, a comment every 15 s (`gw/context.py:46`) | Vulcan: `proxy_buffering off`, read and send timeouts of 3600 s, `proxy_http_version 1.1` with an empty `Connection`, no gzip for the location (A.2). hera's module sets `proxy_buffering off` and its own timeouts already (A.4). The gateway also sends `X-Accel-Buffering: no` on the stream (Drafter, E5) |
| The client's address reaches the gateway | limits and the intake's source check (5.6 rows 6 and 12) | Vulcan sets `X-Forwarded-For $remote_addr`, replacing any the client sent. hera's module appends its own peer, as every route of it does (`$proxy_add_x_forwarded_for`, `nix/config/launchd.nix:234`), so the header arrives as the client's address and then Vulcan's, and the gateway reads it from its end (5.6 row 6) |
| hera's hop sets `Host` to the gateway's loopback authority | the gateway serves a request only under `127.0.0.1:<its port>` or `localhost:<its port>` and answers every other `Host` 404 before anything is counted or checked, which stops a page under a name that its own resolver points at 127.0.0.1 (the fix wave of phase W1) | hera's module sets `Host` to `127.0.0.1:<the gateway's port>` on every origin server already, as the nix-config session confirmed for the staging route |
| hera's route admits Vulcan alone | a peer that reaches the route directly passes neither Vulcan's `/v1/ha/` rule nor its log rule | asked of the module, which today gives every route's server the gateway's whole list of allowed sources (`launchd.nix:105-107`, `:223-224`), and hera's list holds more peers than Vulcan (`nix/config/darwin.nix:144-155`). Until it can, those peers are devices of 6.3's first row |
| No access log of this vhost or route | the gateway keeps no access log by design (`gw/api/app.py:211-226`, design 12.9); a request path names item and session ids, and `GET /v1/history?q=` carries John's search words | `access_log off` on Vulcan; asked of hera's module, whose route servers each write one today (`launchd.nix:221`) (Drafter, E6). nginx's error log still names the request line of a failed upstream call, a search's words included: a stated residue |
| `/v1/ha/` is refused to every address but Home Assistant's | three wrong-secret calls trip the breaker (C7.7), whose reset is now the terminal's | an `allow` and `deny` pair on that location of the Vulcan vhost (Drafter, E7) |
| The response headers of section 6.1 pass unchanged; nginx adds none | one place sets the policy, and a test reads it | no `add_header` on either hop |
| HTTP/2 to the browser | one stream for each open tab; HTTP/1.1 allows a browser about six connections to an origin (browser fact) | `http2` on the Vulcan vhost if it is not global |

An nginx reload ends open streams within its shutdown window (`nixos/modules/services/web.nix:30-32`); the client reconnects with its cursor (section 7.4).

**The gateway's listener mode** (Call, D2; Drafter, E1). `gateway.toml` gains `listen`:

| `listen` | Listeners | Used by |
|---|---|---|
| `"addresses"` | today's two TLS listeners on `lan` and `wg`, the gateway's own CA and leaf (`gw/api/app.py:118-226`, `gw/tlsid.py`) | the native app, until the archive (section 14); the default until then, so no existing setup changes |
| `"loopback"` | one plain HTTP listener on `127.0.0.1` at `port`; `lan` and `wg` are neither required nor read; no TLS identity is made | the web client; the only mode that is packaged |

**The development arrangement.** The development gateway serves TLS on `127.0.0.1:7444` today (`gw/api/app.py:193`; `gateway/README.md:387`), so D2's "stays direct" needs the loopback mode too: with `listen = "loopback"` it serves `http://127.0.0.1:7444`, which a browser treats as a secure context (browser fact; spike S1). One gateway serves one mode. The Simulator cannot use a plain listener, so a builder who wants the native app beside the page runs a second development gateway, `--state-dir` of its own, `listen = "addresses"`, another port; each state directory carries its own fixture fleet (Drafter, E1). There is no Vite development server in the path: `vite build --watch` writes `web/dist`, and the gateway serves it, so development runs under the real origin and the real policy (Drafter, E2).

**One development gateway, reached both ways** (Call, D12; Drafter, E23). The gateway that staging fronts is also reached directly, at `http://127.0.0.1:7444`, by a browser on hera; Playwright's own gateways are reached only so. Its `origin` is the staging name while it is fronted, and the loopback address otherwise; `origin` is where printed and sent links point (the pairing link, a notification's link). Beside it the development gateway accepts its loopback address as an origin, and production accepts its one. Only pairing asks which origin a page came by, and the page says so itself (5.2): `pair` on a fronted development gateway prints both links, staging's first. Nothing else depends on the way in: 5.6 row 6's header rule gives each request its client address either way, and HSTS is sent only with an `https` origin on a request that carried a forwarded address.

## 5. Sign-in and devices

### 5.1 The key

One key per browser profile and origin (Call, D3): ECDSA P-256, made by `crypto.subtle.generateKey` with `extractable: false` and the usage `sign`, kept as a `CryptoKey` in IndexedDB beside its public point and its device id. It signs every request the page makes. There is no second key: a web device has no `roster` key (Drafter, E3), and the three calls that take one (`gw/api/app.py:72-77`) are not open to it.

"Non-extractable" binds the page's own scripts: no script can read the private key. It does not bind the machine. A process that reads the browser's profile directory may copy the key where the browser stores it unwrapped (browser fact; Chromium keeps it in the profile's files, Safari wraps it under a keychain item). On hera every agent runs as John's user (design 3.2), so a browser profile on hera is within every agent's reach, as its panes already are. The answer journal (section 7.2) is what exposes a copied key's use.

### 5.2 Pairing, step by step

| Step | hera's terminal | The browser |
|---|---|---|
| 1 | `agent-inbox pair --name "Phone Safari"`; the factor, as today (`gw/cli.py:186-255`) | |
| 2 | prints a QR code and, on its own line, `https://inbox.vulcan.lan/pair#<code>`: the one-time code, 128 bits, 300 s (`gw/pairing.py:46`, `:86-94`), in the fragment, which reaches no server and no log | John opens the link: the camera on the phone, a click or a paste on the Mac |
| 3 | waits, looking once a second (`gw/cli.py:287-294`) | the page reads the code, removes the fragment with `history.replaceState`, and shows `Pair this browser` with one button. Nothing is sent before the tap |
| 4 | | on the tap: `navigator.storage.persist()`; the key is made and stored as pending; `POST /v1/pair`, signed under `pair:<point>` (C4.4) |
| 5 | shows `Confirm on Phone Safari (web, no roster key): 239 620 matches? [y/N]` (`gw/vocab.py:422-428`, amended) | computes the comparison code itself, checks it against the 202's, shows `Confirm on hera: 239 620`, and reads `GET /v1/sync` every 2 s, which answers 403 `device_pending` (C6.3) |
| 6 | `y`, then the factor again (CC-31); `paired <device id>` | the sync succeeds; the key is marked active; the stream opens |

Failures on the page: `pair_code_invalid`'s line for a code used, unknown or expired; `Pairing failed: codes differ` and the key deleted; `Pairing lapsed: run agent-inbox pair again.` when the pending device is dropped after 600 s (`gw/pairing.py:47`). A page that already keeps a key asks `Replace this browser's pairing?` first; a pairing that replaces a key wipes the page's stores as a revocation does (Drafter, E4: one origin is one gateway, and with no pin to tell a rebuilt gateway from the same one, every new pairing starts clean).

**An installed app cannot be reached by the camera**, which opens the browser; and an installed app keeps storage of its own on iOS (D7) and in Safari's Add to Dock on the Mac (browser fact). So the pairing screen also takes the link, or the bare code, pasted into a field (`Paste the pairing link from agent-inbox pair on hera.`, the Mac's line of C11.7, kept).

**The comparison code** (Drafter, E3). Its inputs today include the roster key and the certificate pin (`gw/pairing.py:97-101`), neither of which a web device has. A web pairing uses version 2:

```
input = "agent-inbox pair v2" LF code LF sig_key LF origin     (UTF-8)
code  = first 8 bytes of SHA-256(input), big-endian, mod 1,000,000, six digits
```

`origin` is a new field of the pairing body, which the page sets to `location.origin`. The gateway refuses the body, 400 `malformed`, unless that is an origin it accepts: `gateway.toml`'s `origin`, and for the development gateway its loopback address beside it (section 4; Drafter, E23). A page served under any other name is refused, and one that lies about its name shows another code. Vector P2 joins C12. What the code proves is what it proved before: the key the terminal is about to enrol is the one in this browser, so a code stolen and used first by another party shows a number that John's page does not.

### 5.3 Further browsers, loss, revocation

- **Every further browser** is paired the same way and awaits the terminal alone (John, J19; today a second device also awaits an enrolled one, `gw/pairing.py:151`). The intended set is four or five entries: the phone's Safari, the phone's Home Screen app, the Mac's browser, the Mac's Dock app where it is Safari's, and the iPad's.
- **A lost key** (site data cleared, a private window, eviction; recon section 2) shows the unpaired screen: `This browser is not paired.` John pairs again. `agent-inbox pair`, when its `--name` is an active web device's name, offers after the confirmation to revoke that older entry (Drafter, E8), so a re-pairing leaves no dead entry behind.
- **Revocation** is `agent-inbox revoke <device>` at the terminal (`gw/cli.py:297`), which closes the device's streams at once (`gw/api/roster.py:58-59`). The page, at its next call, reads 403 `device_revoked`, wipes its stores, deletes its key and shows the unpaired screen.
- **The device list** in Settings is read-only: each device's name, platform, state, pairing time and key fingerprint, from the roster that every sync carries (`gw/api/reads.py:228`).

### 5.4 Storage persistence

The page asks for persistent storage at the pairing tap, a user gesture, and reads `navigator.storage.persisted()` at each open. Settings says which holds: `Storage: persistent`, or `Storage: the browser may clear it, and this browser would then be paired again`. Safari's seven-day removal of script-written storage applies to a site not used in the browser, not to a Home Screen app (browser fact); a tab left unused for a week is the expected way to lose a key, and costs one pairing.

### 5.5 What the web client no longer verifies

| Native check | Where | What happens to it | Why that is acceptable |
|---|---|---|---|
| The certificate pin; no chain, name or date | `core/Net/PinnedTransport.swift:4-31` | Gone. The browser verifies the name against John's root, which each device already trusts for `hass.vulcan.lan` (Appendix A.5) | John chose the name and the CA (J14). The cost is stated in 6.3: Vulcan's CA joins the trusted base |
| The `roster` key under Face ID, Touch ID, the Watch or the login password; the enrolment watch; the rekey | `core/Security/SecureEnclaveKey.swift:225-239`, `BiometryWatch.swift`, `RosterGuard.swift`; C6.4 | Gone. Roster acts are the terminal's, under hera's factor | The factor is the one gate no process of John's user can produce (design 3.2); a guard the browser cannot prove would be the device's false word |
| Approval of a second device by an enrolled one | `core/Side/RosterModel.swift`; C6.4 | Gone: the terminal confirms every device, with the factor twice | J19 |
| Hardware-held keys | Secure Enclave | A non-extractable WebCrypto key | 5.1 states the difference; the journal detects use of a copy |
| `software_key_refused`, `simulator_refused`, and the build's own refusal of the other environment's link | `gw/pairing.py:134-137`; C4.6 | Not applied to `web`. A development page lives on another origin and can call only its own | the page and the API share an origin, so a page cannot meet the wrong gateway |
| Listener choice, "home is where the LAN answers", `not_home` | `core/Net/ListenerPolicy.swift` | Gone with the two addresses and the refresh | one name |
| Complete file protection of the store | design 13.7 | The device's own disk encryption | the cache holds less than the native store did (7.3) |

**What it still verifies, ported** (Drafter, E9; D6's list does not name these, and J17 asks for parity): the audit chain link by link from a stored checkpoint (`core/Security/AuditChain.swift`; C4.5, vector A1); the answer journal, each answer id attributed to this device checked against the ids it signed (`AnswerJournal.swift`; design 12.9); and the roster watch. Since no browser sees another approved, the watch changes its rule: any device that becomes active and that this browser has not acknowledged raises one device alarm, `New device paired: {name} ({platform}), {time}`, cleared by Acknowledge. A pairing John made costs one tap on each other browser; one he did not make is seen everywhere.

### 5.6 Every change to the server

| # | File and function | Change | Contract |
|---|---|---|---|
| 1 | `gw/config.py`: `KEYS` (`:57-58`), `load_config` | New keys `listen`, `origin`, `web_root`, `forwarders`, `push_contact`. In `loopback` mode `origin`, `web_root` and `forwarders` are required in production; development defaults them to `http://127.0.0.1:<port>`, the checkout's `web/dist` and none. `lan` and `wg` are required only in `addresses` mode | C0.1; C7.6's table gains rows |
| 2 | `gw/api/app.py`: `Listeners`, `start_listeners`, `check_bindable`; `gw/server.py:554-592` | The loopback mode: one `TCPSite` on 127.0.0.1 with no `ssl_context`; `ensure_tls` is not called | C0.1, CC-1, CC-2 |
| 3 | `gw/api/app.py`: `build_app`; new `gw/api/static.py` | Static routes, each explicit: `/`, the client's routes (`/stream`, `/item/{tag}`, `/history`, `/fleet`, `/health`, `/settings`, `/pair`), `/assets/{file}`, `/sw.js`, `/manifest.webmanifest`, `/build.json`, `/icons/{file}`. No catch-all: an unrouted path stays 401 `signature_missing` unsigned, as `gateway/tests/test_app.py:206-217` pins | new C0.7 |
| 4 | `gw/api/app.py`: `_authenticate` (`:369-395`), new `_static_call` beside `_ha_call` (`:398-402`) | Static routes pass unsigned, decided by the matched route's canonical path, as `/v1/ha/*` is | C3.1 |
| 5 | `gw/api/app.py`: new outermost middleware `_headers` | Section 6.1's headers on every response, refusals and the stream included; `Cache-Control: no-store` on every `/v1/` response; the static cache rules | new C0.7 |
| 6 | `gw/api/app.py`: `_caps` (`:331-366`); `gw/limits.py`: `AddressLimiter` | The source address is the client's. In `loopback` mode, from a loopback peer, `X-Forwarded-For` is read from its end, since hera's nginx appends its own peer (section 4): where its last address is one of `forwarders`, Vulcan's address as hera sees it, and another stands before it, the client is that other, which Vulcan's nginx set; otherwise the client is the last address, a peer that reached hera's route without Vulcan. With no header the client is the peer itself: in development that is the direct way in; in production it is logged once as `proxy.no_forwarded_address` and shows in health. Numbers unchanged: 300 a minute, bursts of 60, four bodies in flight (`gw/limits.py:80-90`) (Drafter, E26) | C3.1 caps |
| 7 | `gw/api/app.py`: `_authenticate`, after the nonce; `gw/limits.py`: new `DeviceRequests` | A limit per device key, 600 a minute with bursts of 120, 429 `rate_limited`: the limit that no header can evade (Call, D2) | C3.1 |
| 8 | `gw/pairing.py`: `PLATFORMS`, `KEY_STORAGES`, `ROSTER_GUARDS` (`:48-50`), `_pairing_fields`, `begin_pairing`, `comparison_code`, `pair_url`; `gw/vocab.py:414-428` | `web`, `webcrypto`, `none`. A `web` body must carry `key_storage` `webcrypto`, `roster_guard` `none`, `roster_key` null and `name` null, and no other platform may carry any of those; else 400 `malformed`. It also carries `origin` (5.2). A web device awaits `["terminal"]` whatever the roster holds; takes its name from the terminal's `--name`, kept with the code; enrols its sig key alone; uses comparison code v2. In `loopback` mode `pair_url` gives `<origin>/pair#<code>` | C6.1, C6.2, C6.3, C6.5; C4.4; C4.6's table; vector P2 |
| 9 | `gw/store.py`: schema version 10 (`:25`) | `pair_codes.name`; the tables `push_subscriptions`, `push_queue` and `push_cards`, given to the column in 10.3. `devices.roster_key` stays NOT NULL (`:81-84`) and holds an empty value for a web device, so no table is rebuilt; `lookup_key` finds no `.roster` key for one | C7.5 |
| 10 | `gw/pairing.py`: `build_report` (`:369-382`); `gw/api/reads.py:416-420`; `gw/builds.py`: `check_build` (`:321-337`) | A third form of `build`: 64 hex, the bundle id (section 9.3), taken only from a `web` device, which sends no `profile_expires`. For a web device `check_build` raises nothing | C2.4, C6.2, C6.5, C9.4 |
| 11 | `gw/health.py` | `health.web`: `{"bundle": <64 hex>, "origin": <string>}`, null in `addresses` mode; `notifier.push` (10.2); `proxy` `ok` or `no_forwarded_address` | C10.1 |
| 12 | `gw/api/ha.py`: `check_source` (`:189-195`); `gw/api/app.py:351` | In `loopback` mode the intake is served on the one listener, and H2 compares `ha_host` with the client address of row 6. A call that a page open in a browser on hera could have made is answered 404 `not_found` before the secret check, with no strike toward the breaker: one that carries a `Sec-Fetch-Site` header, and in production one that carries no `X-Forwarded-For` (the whole-branch review of phase W1) | CC-1, C7.3, C7.6 |
| 13 | `gw/notify/notifier.py`: `Notifier.on` (`:91-100`) | The device `ha_iphone` names must be active; its platform is not asked (Call, D3). The key keeps its name | C7.7, C4.6 |
| 14 | `gw/notify/compose.py:35`, `:180-182` | Links from `origin` (section 10.1) | C7.1, C7.2, H1 |
| 15 | `gw/cli.py`: new `breaker reset`; `pair` | The breaker's reset at the terminal, under the factor (Drafter, E10): today only a device's roster key clears it (`POST /v1/breaker/reset`), and `gw/cli.py` has no command for it. `pair` stores `--name` with the code and offers E8's revoke | C3.6; design 13.9 |
| 16 | new `gw/api/push.py`, `gw/notify/push.py`; `gw/notify/policy.py`, `notifier.py` | Sections 10.2 and 10.3 | new C7.10; C7.5, C7.8, C7.9; C1.2 |
| 17 | `gw/api/reads.py`: the items read | A third form of `GET /v1/items` (Call, D14): `?tag=<16 hex>` returns `{"item": Item}`, the item the store holds under that tag, in any state. The store finds it by `items.tag`, a unique column (`gw/store.py:62-65`), as the intake finds a card's item (`gw/api/ha.py:263`); the gateway issued every tag, so it needs no other index. It is the snapshot form: `context` `null` and, for a Positron item, the text set withheld, so that the calls which return a Positron session's words stay C1.6's six (Drafter, E27); the item screen then loads the item whole by its id, as it always does. 404 `unknown_tag`, the intake's code (`gw/vocab.py:44`), for a tag that is no stored item's, the summary's among them; 400 `malformed` for a tag out of form, or given beside `state` or `ids`. It spends the item reads' budget (C3.2) | C3.1's table, C3.2 |

**Retired with the native app**, in phase W8 and not before, since the reference must run until parity: section 14 lists them. Until then both vocabularies stand side by side, and the production gateway, which has never run (John's J9), starts in `loopback` mode with web devices only.

**H2 after the change, stated plainly.** Today the intake's source check cannot be passed from hera itself, since a local process connects from hera's address (`gw/api/ha.py:192`). Behind a loopback listener any process on hera is a loopback peer and can write the header. H2 then stops other machines of the LAN, and no longer a process on hera; H1 still stops both, since hera holds only the hash of Home Assistant's secret (C7.6).

## 6. The page's security

### 6.1 The rules, as requirements a reviewer can check

| # | Requirement | Enforced by |
|---|---|---|
| P1 | No HTML is ever made from a string: no `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `dangerouslySetInnerHTML`, `document.write`, `DOMParser`, `createContextualFragment`, `srcdoc`, `eval`, `new Function`, string timers | `web/test/policy/sources.test.ts`: fails on any of these tokens under `web/src`. `bundle.test.ts`: the built bundle holds `innerHTML` exactly as often as the pinned Preact's own code does (its unused `dangerouslySetInnerHTML` branch), a count the test states beside the Preact version. In the browser: P2 |
| P2 | Trusted Types are required, and one policy exists, `inbox`, with `createScriptURL` alone, which returns `/sw.js` and throws for anything else | The header of P4; `e2e/policy.spec.ts` assigns to `innerHTML` in the page and expects the browser's refusal (Chromium, and WebKit where it enforces); every end-to-end test runs under the header and fails on a console policy violation |
| P3 | Markdown is parsed to a typed tree and drawn as DOM nodes by the client's own code. Links: scheme `https` only (D4 as the coordinator amended it on the drafter's objection: the native app made only `https` links tappable, `app/AgentInbox/Views/MarkdownView.swift:13-16`; any other link is drawn as its text), never the page's own origin (the native rule against the app's own scheme, `core/Item/MarkdownBlocks.swift:73-85`); drawn with their host beside them; `target="_blank"`, `rel="noopener noreferrer"`; `href` set from `new URL(...).href` in one function, `core/markdown/links.ts`, the only place an `href` is assigned. Images are links, never fetched | `links.test.ts` with a table of hostile links (`javascript:`, `data:`, `blob:`, a mixed-case scheme, a scheme after white space or control characters, the own origin, a credential in the authority); `sources.test.ts` allows `.href =` in that one file |
| P4 | Every response carries the headers below | `gateway/tests/test_headers.py`: every route, every refusal status and the stream's first bytes |
| P5 | The page requests nothing from another origin: no font service (system fonts until 2026-12-02; since then the one face of the page's own bundle, under `font-src 'self'`), no analytics, no CDN | `connect-src 'self'` and `default-src 'none'`; `e2e/policy.spec.ts` fails on any request whose host is not the gateway's |
| P6 | The index is `no-cache`; assets are content-hashed and `immutable`; every `/v1/` response is `no-store` | `test_headers.py` |
| P7 | The dependency tree is small and fixed: run-time `preact` and `@preact/signals` only (D5); a lockfile; `ignore-scripts=true`; built in nix from the lockfile's hash | `web/test/policy/deps.test.ts`: `dependencies` equals that list; the nix build has no network |
| P8 | The service worker never reads the key, never calls `/v1/`, and caches only the build's own files | `sw.test.ts` on its route classifier; `sources.test.ts`: `sw.ts` imports nothing from `core/` but the push payload's type and check |
| P9 | No text is in a URL, a title or `history.state`: not a word that a session wrote, and not a word of John's. They hold a route, an opaque tag, the client's own words and counts, and the identifiers that section 8 names (an item id, a session id, a steward's name, a topic's name). No text of a Positron item is in any store | `routes.test.ts`: `HistoryState` is a type whose only strings are those identifiers, and each is checked against C0.5's pattern before it is kept; `e2e/positron.spec.ts` shows a Positron item, a chat and a session's detail, reloads, then dumps IndexedDB, the cache storage, `document.title`, the URL and `history.state`, and finds none of the fixture's text and no string outside those patterns |
| P10 | No translation, reader or summary feature is invited to read the page: `translate="no"` on the root, `<meta name="google" content="notranslate">` | `index.html`; a unit test reads it |

**The headers** (Call, D4; Drafter, E11 and E12 add two):

```
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:;
  font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none';
  frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types inbox
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
Strict-Transport-Security: max-age=31536000
```

- **`trusted-types inbox`** (E11). `navigator.serviceWorker.register` takes a script URL, which `require-trusted-types-for 'script'` makes a guarded sink (browser fact), so the page must hold one policy to register its worker. Without the `trusted-types` directive any script could create any policy; with it, exactly one name is allowed, and the client creates it once at start, before anything else runs.
- **`Strict-Transport-Security`** (E12), sent only in `loopback` mode with an `https` origin: a lapsed certificate then stops the page and offers no click-through, which is the right failure for a page that holds a key.
- `style-src 'self'` forbids style attributes in markup; components set styles through classes and the CSSOM, which the policy allows (browser fact).
- Vite is configured so that the build emits no inline script and no `data:` script or style: `build.modulePreload.polyfill: false`, `build.assetsInlineLimit: 0`, no served source maps.

### 6.2 What a script in the page could do, and why none gets there

A script that ran in the page could sign any call as John until the device is revoked, read whatever the page shows, replace the page's push subscription with one of its own, and persist itself through the service worker's cache. It could not read the key or outlive a revocation. So the whole of P1 to P8 exists to keep the count of such scripts at zero, by three independent layers: the client makes no markup from strings (P1, P3); the browser refuses script that is not a file of the origin (`script-src 'self'`); and Trusted Types refuse the string sinks themselves (P2). The sources of hostile text are every string a session wrote: asks, labels, contexts, commands, pane text, chat messages, titles, review diffs, steward files. The sanitizer removes controls and masks credentials (C0.4) and does nothing about HTML, by design.

### 6.3 The threat model

| Who | Can | Cannot |
|---|---|---|
| A device on the LAN or the tunnel that is not paired | fetch the client's files, which hold no secret; open the pairing page; send unsigned or malformed requests, 300 a minute an address; hold connections open against nginx's own timeouts; where E7's nginx rule is absent, post to `/v1/ha/answer` and trip the breaker with three wrong secrets (C7.7), a denial of service that exists today on the LAN listener | read or answer anything; pair, which needs a 128-bit code issued after the factor; reach the gateway but through the two hops, or hera's route directly once it admits Vulcan alone, as section 4 asks; replay a request, which it cannot capture and whose nonce is spent (C4.3); strip TLS after the first visit (E12) |
| A machine on the path between the hops | see ciphertext; drop or delay it | read or alter a request or the page: TLS on each hop, the second verified against the Vulcan CA as `hera-llm-proxy` verifies (`nixos/modules/services/hera-llm-proxy.nix:93-153`) |
| Whoever controls Vulcan's nginx, or can issue a certificate for the name | **serve another page under the origin, which then signs as John from every paired browser that loads it**, and may leave a service worker behind; read every response in the clear | forge a request without a browser loading its page; use a revoked device |
| A process on hera | everything it can do today: type into any pane, read the store's files; also connect to the loopback listener and write the forwarded address (5.6) | sign as a device, unless it copies a key from a browser profile on hera (5.1); pass H1 |
| A web page open in a browser on hera | send unsigned requests to the loopback listener, which answer 401, and fetch the client's files; and, in a browser that sends no `Sec-Fetch-Site` header with them, turn health's `proxy` line to `no_forwarded_address` until the gateway's next start, from which nothing else follows (the contracts' C0.7) | reach the intake (5.6 row 12), sign, or read a response cross-origin; nor, served under a name that its own resolver points at 127.0.0.1 and so of one origin with the listener, reach anything at all, since the gateway answers 404 to every `Host` but its own loopback authority, which hera's hop sets (section 4) |
| Whoever holds an unlocked paired browser | answer as John, protected items included (John's answer 1 of 2026-11-07) | approve or revoke a device, or reset the breaker |
| A browser extension with access to all sites | read the page and act in it | be stopped by the page: John's act is a profile without such extensions (section 15) |
| A push service (Apple, Google, Mozilla) | see hera's address, the subscription's endpoint, timing, size, the tag as `Topic`, the VAPID contact | read a notification, which is encrypted to the browser (RFC 8291) |

The second consequence of D2 reads "authenticated end to end by its device signature, which no proxy can make". That holds for a forged request. It does not hold for a replaced page: the page is the trust root of every signature its browser makes, and Vulcan serves it. Natively Vulcan was not on the path at all. Recovery from a served-page compromise is: fix Vulcan, revoke every device at the terminal, clear site data on each browser, pair again.

## 7. The client

### 7.1 Stack and layout

TypeScript in strict mode, Vite, Preact with signals; no router and no state library beyond the client's own (Call, D5). Development dependencies, named: `typescript`, `vite`, `@preact/preset-vite`, `vitest`, `@playwright/test`, and `fake-indexeddb` for the storage modules' unit tests (Drafter, E13; nothing of it reaches the bundle).

```
web/
  package.json  package-lock.json  .npmrc  tsconfig.json  vite.config.ts  playwright.config.ts
  index.html
  public/        manifest.webmanifest, icons/*.png
  scripts/       stamp.mjs (the bundle id and build.json)
  src/
    main.tsx     the Trusted Types policy, the app's wiring, the mount
    sw.ts        the service worker, a build entry of its own
    core/        no DOM import anywhere (a test checks it)
    ui/          Preact components, one directory per screen
    styles/
  test/
    policy/      the source, bundle and dependency scans of 6.1
    fixtures/    wire samples (7.2)
    PORT-LEDGER.md   each Swift test file and its counterpart, or why it has none
  e2e/           Playwright
```

### 7.2 The core modules

"Rule" says whose rule the module carries: the server's, which the module shows and never re-makes (D6), or the client's. Vectors: "C12" is the contracts' section 12; "wire" is the 50 JSON samples of `app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/`, copied to `web/test/fixtures/wire/` in W2, since their directory leaves main at the archive; "Swift" is the named module's tests, translated and entered in the port ledger.

| Module (`web/src/core/`) | Does | Ports | Rule | Vectors |
|---|---|---|---|---|
| `wire/` | types and decoders of every wire object; wire time; ids; an unknown enum value marks the item "needs the pane" (C0.2) | `Wire/` (3,305 lines) | server | wire; Swift (133) |
| `canonical.ts`, `digest.ts` | canonical JSON (C5.2) and the display digest (7.6) | `Wire/CanonicalJSON.swift`, `Digest/DisplayDigest.swift` | shared, byte for byte | C12 D1 to D3; `gateway/tests/fixtures/digest_vectors.json`, `item_d1.json` |
| `crypto/key.ts`, `sign.ts`, `query.ts` | the key in IndexedDB; C4's three headers and base; C4.2's query encoding; a fresh nonce and `created` for every transmission | `Security/RequestSigning.swift`, `QueryEncoding.swift` | shared | C12 S1, verified with WebCrypto; Swift |
| `crypto/comparison.ts` | comparison code v2 | `Security/ComparisonCode.swift` | shared | P2 |
| `net/endpoints.ts`, `client.ts` | the table of calls; one signed `fetch` per call; refusals as C0.6 | `Net/Endpoints.swift`, `GatewayClient.swift` less listeners | server | Swift |
| `net/sse.ts`, `stream.ts`, `reconnect.ts`, `sync.ts` | the event-stream parser; the state machine of 7.4; sync until `next == head`; the 410 resync | `Net/SSE.swift`, `SyncEngine.swift`, `ReconnectPolicy.swift` | client, to C2.4 and C2.5 | Swift (119); wire manifests of events |
| `net/presence.ts` | CC-16: a touch report at most every 10 s; not in front once no tab is visible (7.8) | `Net/Presence.swift` | client | Swift |
| `store/db.ts`, `cache.ts`, `marks.ts`, `drafts.ts`, `settings.ts`, `timing.ts` | IndexedDB (7.3) | `Store/`, `Measure/` | client | Swift, on `fake-indexeddb` |
| `store/outbox.ts` | the outbox and its 600 s rule (7.5) | `Item/Outbox.swift` | client; the server knows only `outbox: true` | Swift |
| `security/audit.ts`, `journal.ts`, `rosterWatch.ts`, `alarms.ts` | 5.5's three checks and the device alarms | `Security/AuditChain.swift`, `AnswerJournal.swift`, `RosterWatch.swift`, `DeviceAlarm.swift` | client | C12 A1; Swift |
| `stream/` | rows in two runs; arrival holding and the pill; filters; the pass and "next"; ages; the freshness line | `Stream/` (1,276) | membership, run and counts the server's; order within a run, holding and the pass the client's | Swift (163) |
| `item/answerFlow.ts`, `hold.ts`, `strip.ts`, `answerBar.ts`, `copies.ts`, `pager.ts`, `replyText.ts`, `sheetDraft.ts` | the tap to the outcome; the hold's value (0 to 5 s; the timing is the server's, `gw/holds.py:131-148`); the strip; the shown version and "Changed" | `Item/` (4,145) | the hold, one answer wins and idempotency the server's; the strip, the marks and the lost-202 rules the client's | Swift (333) |
| `markdown/blocks.ts`, `inline.ts`, `links.ts` | the block parser to a typed tree; inline spans; the link rule of P3 | `Item/MarkdownBlocks.swift` (375). The inline parser is new: natively it was Apple's `AttributedString(markdown:)` (`MarkdownBlocks.swift:73-85`) | client | Swift's block and table tests; a new table, `web/test/fixtures/inline.json`, written in W2 (E14: code spans, strong, emphasis, links, autolinks in angle brackets, backslash escapes; nothing else is syntax) |
| `chat/` | entries, folding, composer and draft, confirmations, the scroll rule (since J226 of 2026-12-16 every chat opens at its end, and the native rule's first unread message is carried no more; since CC-213 of 2026-12-18 a list at its end is brought to its end again by hera's word only while no mouse rests on it, section 8's note), `shown_message_id` (7.7) | `Chat/` (1,097) | delivery lines and Send again the server's; what was shown the client's | Swift (113) |
| `side/` | the fleet's model, sections, presentation, rows on screen, details, pane, review | `Side/` (2,496) less `RosterModel`'s acts | the status word, reason and doing line the server's | Swift (218); wire |
| `history/` | days, search state | `History/` | search the server's | Swift (41) |
| `positron/` | the in-memory text cache with epochs; row fetch pacing | `Positron/` | client discipline over the server's withholding (C1.6) | Swift (21) |
| `app/` | the wiring; the pairing flow; the key map; the front rule; the routes | `App/` less the Mac's window rules and the scene code | client | Swift, the key map's and the pairing flow's |
| `lines.ts` | every line the device composes | `Lines.swift` (1,601) | client, to C11.7 and C11.10 | the contracts' tables |
| `push.ts` | the subscription's state (10.2) | new | client | new |

Not ported: `Build/`, `Security/SecureEnclaveKey.swift`, `KeyRing.swift`, `SecretStore.swift`, `CertificatePin.swift`, `DeepLink.swift`, `BiometryWatch.swift`, `RosterGuard.swift`, `Net/PinnedTransport.swift`, `ListenerPolicy.swift`, `Store/FileProtection.swift`, the full-swipe measurement's haptics, and the Swift stand-in for the gateway (`FakeGateway`, 3,596 lines), whose place the development gateway takes (section 11).

### 7.3 Storage

One IndexedDB database, `inbox`, with these stores. Nothing else is written anywhere: no `localStorage`, no cookie.

| Store | Holds | Never holds |
|---|---|---|
| `key` | the `CryptoKey`, its public point, the device id, pending or active | |
| `cache` | the cursor; the unread stream's item snapshots as sync served them, so without context and, for a Positron item, without title, ask and options (C1.6); counts, health and the roster of the last sync | history, chat messages, contexts, pane text, the fleet |
| `marks` | opened marks. Until J226 of 2026-12-16 also each chat's last message seen, which only the chat's opening read: none is written or read any more, and one that a browser kept goes by its age | |
| `drafts` | a personal chat's composer draft and a sheet's draft | a Positron item's or chat's |
| `outbox` | routine answers and personal chat messages given offline, each with its ids, its tap time and, for a message, its `shown_message_id` | a risky or protected answer; anything of a Positron item; a Reply; a held Chat (C3.3) |
| `journal`, `audit` | the answer and message ids this device signed; the audit checkpoint; device alarms | item text |
| `settings`, `timing` | the hold, the full-swipe switch, the time-per-item log | item text |

- The cache is what "opens on what it last showed" (D6). An entry that no sync has confirmed for 7 days is deleted at the next open, the design's content rule (13.7).
- Chat messages are not cached. A chat whose messages the page has not listed takes no send: its composer reads `Offline: opens when hera answers`, and the draft is kept (Drafter, E15). This is the offline form of the first anti-goal.
- After a 410 the page reads the open items and resumes from their `head`; it does not read 30 days of history as C2.5 has a device do, since it keeps none (C2.5 gains that sentence).
- The page takes the same way with no 410 wherever a catch-up would walk the log's past, which brings nothing that the open items do not (John, 2026-12-14: an app opened for the first time read hera's whole log, 91,019 events of fifteen days, for about 30 s before it showed anything of today). A fresh cache, at cursor 0 with no sync confirmed, as after a pairing, after the 7 days and after the cache was emptied, begins with the open items and asks no page from 0. The first catch-up of a page, until it has once reached `head`, whose page stops short of a `head` more than 2,000 past its cursor keeps nothing of that page and reads the open items (7.4); a page that has reached `head` since it was loaded walks the log however far behind, since it may still track a write whose settling only the log's events carry, and its replacement of the cache would move it under another tab.
- A resync settles what it did not bring (C1.6; CC-195). The open items name no item that left the stream in the events passed over, and such an item may have turned Positron first. So the write that replaces the cache lists, under the cache's record `owed`, the id of every item that a draft, a letter sheet's condition, a waiting message or a waiting answer's title is kept for and that the open items did not name: ids alone. Once the sync has reached `head`, and before the stream opens, the page reads those ids by `GET /v1/items?ids=`, fifty at a time. Kept: the words of an item the gateway serves with `positron: false`. Swept, as the write of a Positron snapshot sweeps: those of an item served as Positron's, of one the gateway holds no more, of one whose answer cannot be read, and of an id that is no item's. A read that fails or is refused sweeps nothing; the list stays in the store, through a reload too, and is read again after the next sync that reaches `head`.
- *Note of 2026-12-18 (CC-214): a read of those ids that settled nothing is told.* The bullet above says that a read that fails or is refused sweeps nothing and is made again after the next sync that reaches `head`. Until this note it also said nothing anywhere: no fault, no line and nothing on the console, while the device went on holding words that nothing had said it may keep, for as long as the stream stayed open (the audit of 2026-12-17, audit-49 F3). The page now writes one error to its console for such a read, as it writes any fault of the sync engine, whose name is all it gives: `sync fault (internal): OwedUnsettled(refused 429, 3 owed)`. That is the class of what failed the read, a call's kind and a refusal's status (`refused 429`, `transport`, `decoding`) or else the error's name, and how many ids stay owed, those of the read that failed and of the reads not made after it. It holds no word of an item, no id and no message. The kind before it is `decode` for an answer that cannot be read and `internal` otherwise. No fault is set: the freshness line reads what it read, and the stream opens. A repeat of the last line written is not written again, until a settling ends with every read answered or finds nothing owed: a read that fails another way, or with another count, is written, and so is the first line when it comes again after that one; a read that the page's own abort ended, as at hiding, writes nothing (`OwedUnsettled` and `#settleOwed` of `src/core/net/sync.ts`; `test/core/net/sync.test.ts`).
- All tabs of one browser share this database. 7.8 says what they coordinate, and what they do not.

### 7.4 The stream reader

`EventSource` cannot set headers, so the stream is a signed `fetch` whose body is read as a `ReadableStream` and parsed by `sse.ts` (D6; recon section 2).

```
 unpaired --pairing--> hidden <-------- visibilitychange: hidden (abort; presence false)
                         |  visible
                         v
        +----------->  syncing  --410--> resyncing (GET /v1/items?state=open; replace cache;
        |                |                            cursor = head) --> syncing
        |                | next == head
        |                v
        |            connecting  (GET /v1/stream?after=<cursor>, signed)
        |                | 200                 | 410 --> resyncing
        |                v                     | 403 device_revoked --> wipe --> unpaired
        |              live  ------------------+ 401 created out of window --> clock line; backoff
        |                | body ends, an error, or 45 s with no byte
        +-- backoff <----+   (1, 2, 4, 8, 16, then 30 s; back to 1 s after a stream that lived 60 s)
```

- The delays are the native ones (`core/Net/ReconnectPolicy.swift:1-25`; C2.4). The watchdog is 45 s, three of the gateway's 15 s comments; the native app allowed 60 s (`PinnedTransport.swift:17`).
- `syncing` goes to `resyncing` without a 410 in two cases (7.3; `core/net/sync.ts`): at a round's start on a fresh cache, before any page is asked; and, until the engine has once reached `head` since it was made, on a page short of a `head` more than 2,000 past the cursor it was asked from (`FAR_BEHIND_EVENTS`, four pages of 500), which is not kept. A round that has resynced answers neither a 410 nor a page far behind with another resync before its backoff: the 410 is a refusal, and the page is taken as any other. A fresh cache whose resync failed is resynced again after the backoff.
- Each frame with an `id:` advances the cursor after its event is applied and written to the cache in one transaction. `counts`, `health` and `fleet` frames carry no id and are never stored (C2.4).
- The browser's `online` event skips the rest of a backoff; `offline` changes nothing by itself, since only a failed call proves anything.
- **What the screen shows.** `live`: the freshness line's first segment reads live. Every other state: offline with the time of the last sync, the rows drawn from the cache, routine answers offered to the outbox and everything else refused as 7.5 says. A first open with an empty cache shows the freshness line and no rows until the first sync ends; it never shows the empty-stream line, which is true only after a sync.
- *Note of 2026-12-14 (J224): a hidden page whose own notifications are on still listens.* John's word: "when that page is loaded and running in Firefox, I will receive notifications about new inbox entries when they appear." By the machine above a hidden page aborts its stream, so a background tab learned of no row and could tell him of none. The machine is unchanged, and the engine still stands `hidden` with its stream given up. But while `Notify here while this page is open` is on and the browser's permission is granted (10.4), each read again as the page goes hidden, a hidden page follows the stream by a listener of its own (`core/net/listen.ts`): one signed `GET /v1/stream?after=<cursor>` from the cache's cursor, asked again after the same delays when it ends, and given up at a 410 or a 403 until the page's next hiding. The listener writes nothing and moves no cursor; it reads only `item` events, and hands each snapshot to the session, which keeps it in memory, a Positron item's in its withheld form, beside what it holds, for the one purpose of telling the notifier which rows came and went. What precedes a stream's first `counts` frame is that stream's replay. The replay of the listener's first stream raises nothing: the page knew those rows as it was hidden, or meets them as known when it is shown. The replay of a later stream is the gap's, since a background tab's stream is asked anew often (throttled timers, the watchdog, a change of network, the machine's sleep): its new rows are gathered and raise when it is over, as a catch-up's do and by the same cap (10.4). Everything else of a hidden page is as it was: presence false, Positron text purged and not read, the time log paused, no outbox flush, no auto-submit, no read of an item, a chat, the fleet or the history. When the page is shown the listener stops and the engine syncs from its own cursor, as it always did: the log brings it every event the listener looked at, with the holds and messages between, so the cache, the cursor and every tracked write are settled by the engine's own events alone. With the switch off, the permission not granted, or on a cache no sync has filled, a hidden page asks the gateway nothing more than before. The request is signed as any read of the device's; it names no id, so the journal (5.5) records nothing of it, and a hidden page writes to no store at all. No page raises while he looks at any page of the Inbox in that browser (10.4).
- *Note of 2026-12-17: the count of a hidden page that listens.* John's word: "there was no badge on the Inbox tab, but when I clicked the tab, it immediately showed one entry in the Inbox." The session's one purpose for the snapshots its listener hands it becomes two: it tells the notifier which rows came and went, and it keeps the number of those rows, the rows the Inbox would list with each snapshot over the held item of its id. While that number stands, the page's title and the tab's icon carry it in the place of the list's own, which is the number of the hiding until the page is shown and has synced. It is a number of rows, a Positron item one row by its id, and no word of any item (P9, E16). It stands through the showing until the engine is `live` again, when the snapshots are let go and the list's own number is the one carried: the same number where the sync brought the same rows, so that the title does not fall to the number of the hiding and rise again within the sync. Nothing else of the machine or of a hidden page changes: the listener asks nothing more, the list is given nothing, and no store is written. With the switch off, the permission not granted, or on a cache no sync has filled, nothing listens and the count is the number of the hiding, as before; no stream is held for the count alone.
- A signature refused for its clock (`created` outside 60 s, `gw/sigs.py:83-86`) shows `This device's clock differs from hera's by more than a minute.` in the freshness line's place, and retries on the backoff (a new device line for C11.7).

### 7.5 The outbox and offline behaviour

The native rules, unchanged (design 9.5; C3.3; `core/Item/Outbox.swift:63-97`):
- A routine answer to an item that is not Positron's, and a personal chat's message, given while hera cannot be reached, wait in the outbox. Within 600 s of the tap, either way of the clock, an entry goes by itself when hera answers, signed then and not before; older answers gather under the review row and go only on John's tap; an older message returns to its composer.
- A risky or protected answer is refused at the tap. A Reply and a held Chat never wait: the text stays in its sheet.
- A call that returns nothing may have been taken: a routine answer waits under its own answer id, so a second send is a replay; any other is uncertain until a sync settles it.
- Revocation and a new pairing empty the outbox.
- The flush runs under a Web Lock named `outbox`, so one tab sends an entry (7.8); a second send would only replay (C3.1).
- What is new: the page may be closed while entries wait. Nothing sends them then; there is no background sync (P8). They go at the next open, under the 600 s rule, so an entry from a page closed for an hour is in the review row.

### 7.6 The display digest

This binds every answer to the text John read (design 4.9, 13.5; C5).

1. **One source.** The item screen, a chat's pinned answer bar and a stream row each draw from a *shown version*: the item object as `copies.ts` handed it to the component (`core/Item/ItemCopies.swift:3-10`). A later version whose digest differs does not replace it on screen; the bar reads the changed line until John takes the new one (design 6.8).
2. **One function.** `digest.document(item)` builds C5.1's object exactly as `core/Digest/DisplayDigest.swift:27-61` does: every key present; options as key and label, in the item's order; `command` only for a permission dialog; `router` only for a router card, with `question_index` 0 when unset; `binding` from the chat. It returns nothing for a withheld item and for a router card that lacks its row id or fingerprint, and the item then cannot be answered.
3. **Bytes.** `canonical.ts` is written by hand to C5.2's seven rules and encodes with `TextEncoder`. Strings go in as `JSON.parse` gave them: never normalized, trimmed or read back from the DOM. The hash is `crypto.subtle.digest("SHA-256", ...)`, as lowercase hex.
4. **At the tap.** `answerFlow.answer` takes a `Shown<Item>`, a type only `copies.show` can make, and computes the digest from it. It cannot be handed the store's newer item by mistake: that does not compile.
5. **Never the echo.** The served `display_digest` is read in one place, a development-only assertion that the page's digest of each shown version equals it (C5.1's "should check, in debug builds"). `sources.test.ts` fails if the field is read elsewhere. A client that sent the served value back would be accepted by the gateway and would have bound nothing.

**Tests.** Vitest: D1 to D3's canonical bytes and digests exactly; the three of `digest_vectors.json`; `item_d1.json`; every item among the wire samples, whose own `display_digest` must equal the computed one; a withheld item; a card without a fingerprint. Playwright, on the development gateway, where the gateway's recomputation is the judge: an answer accepted for a poll, a yes/no, a permission dialog, a steward question, a declared poll and a form's step; and the change case, where the fixture's menu is replaced while the item is on screen, the bar reads the changed line, and a tap forced through sends the old digest and is refused 409 `item_changed`. With the development assertion on, any mismatch on any screen fails the run.

### 7.7 The handover of what the chat showed

This binds a chat reply to the question John had read (John's decision of 2026-11-14; C3.4, CC-74; `core/Chat/ChatModel.swift:68-76`).

1. **What is named.** The `message_id` of the newest agent message that the chat's list showed at the tap, by the list's order (`at`, then `seq`); a divider and a line of other input are not agent messages; `null` when it listed none.
2. **Where it is read.** From the list as last committed to the DOM: the list component records the entries it drew after each render, and the tap handler reads that record, never the store. A message that arrived in the frame of the tap was not read by John and is not named.
3. **When.** At the tap of Send, of a chip, or of Send again, synchronously, before any await.
4. **Kept.** With the message from that moment: in memory, and in the outbox entry if it waits. Every transmission of the entry carries that value, however late. A confirmation the gateway asks for (`confirm_command`, `confirm_control`) is the same send and keeps the first tap's value. A text that returned to the composer and is sent again is a new tap and takes what the list shows then.
5. **Sent.** Always as the key `shown_message_id`, with the id or an explicit `null`; the web client never omits the key, the form C3.4 keeps for old native builds.
6. **A chat not listed** takes no send (7.3).

**Tests.** The Swift chat tests, translated (the 113 of `Chat/`). Playwright runs the handover's rows of both runbooks (`gateway/README.md:617` onward, `app/README.md:388` onward) on the fixture fleet: a reply under the opening is typed under it; a reply written under a message the session has moved past is held with nothing typed, and Send again with the newer message on screen is typed under that one; a reply under a message the director does not hold goes by the direct route; a message queued offline and sent after `dev-fleet later` carries the value of its tap.

### 7.8 Several tabs and windows

A second tab or window of the origin is a supported daily mode: it is what replaces the native windows of a chat and the Fleet (Call, D15). All tabs of a browser are one device: one key, one database, one set of the device's budgets. Exactly four things are coordinated, by the Web Locks API and one `BroadcastChannel` named `inbox` (browser facts; spike S1 tries both in both engines). There is no general cross-tab framework.

| What | Rule | How |
|---|---|---|
| The outbox | one tab sends an entry | the flush runs under the exclusive lock `outbox` (7.5) |
| Presence | the device speaks with one voice: in front while any tab is visible, so that what the policy holds back for presence (C7.8) does not flap as John moves between windows. Today the gateway keeps a device's latest report, whoever sent it (`gw/api/reads.py:113-123`) | each visible tab holds the lock `front` in shared mode. A tab that becomes hidden releases it, then asks for `front` exclusively with `ifAvailable`: granted, no tab is visible, and it reports not in front; refused, it reports nothing. A touch is reported by the tab it happened in, which tells the channel, so that the others begin their 10 s again (CC-16) |
| The pane | one pane view polls for the device at a time, since one view at 2 s spends the device's whole pane budget (C3.2) | the polling view holds the exclusive lock `pane`. A second view, in any tab, draws `The pane is open in another window.` and `Show it here`, which asks over the channel; the holder stops, releases the lock and draws the same line |
| Updates | a change of the service worker's controller never reloads a tab that has something to lose | each tab applies 9.3's own test when the controller changes: with nothing to lose it reloads; otherwise it shows `Update ready` and waits for its own Reload. A tab that stays keeps working, because the build has no lazily loaded part (Drafter, E28: `sources.test.ts` forbids a dynamic `import()`), so a running page asks nothing more of its bundle |

Two consequences of the shared database need no coordination, and are stated so that nobody adds one. An answer's journal entry is written before its request is sent, so no tab raises 5.5's alarm at another tab's answer. And the cache is written by whichever tab applies an event first, each write keyed by the event's seq.

Not coordinated, each a stated limit: every tab holds its own stream; the tabs' reads share the device's budgets and may meet 429, which a tab shows as it would alone; a draft of one chat edited in two tabs is the last writer's; arrival holding, the pass, filters and the selection are each tab's own.

## 8. Screens

Every screen and state of the native app. "Wide" is a window of 1,100 CSS pixels or more: sidebar, list and detail side by side, as the iPad and the Mac had (design 11); from 700 to 1,099 the list and the detail, with the sidebar's entries in the list's header; under 700, one column. Calls are under `/v1`.

| Screen or state | Shows | Calls | Phone | Wide | Keys |
|---|---|---|---|---|---|
| Unpaired; pairing | 5.2's steps and failures; the paste field | `POST /pair`; `GET /sync` every 2 s | full page | centred card | Return on the button |
| Stream | two runs with counts; rows (kind, asker, host, age, ask, marks, the unopened dot); the freshness line; the new-arrivals pill; an unreachable host's group; the review row of unsent answers; the filter bar; the end-of-stream line | `GET /sync`, `GET /stream`; `GET /items?ids=` for Positron rows on screen; `POST /presence` | the root | the list column | J, K, Down, Up; Return or O; 1 to 9, Y, N on the selected row; E; S (J272); `/` |
| Filter sheet | kind, host, group, steward, topic, risky | none | sheet | popover | Esc |
| Item | header and status line; context as Markdown, or pane text in a monospaced face; the options block; the pinned panel: question, default line, options, Reply and Chat. States: poll, yes/no, risky, protected, steward (More, condition, Drop), needs the pane, notice, Positron before its text, multi-question step, more than four options, changed, resolved while read | `GET /items/{id}`; `POST /items/{id}/answer`, `/read`, `/more`, `/drop`, `/chat`; `POST /items/read` | pushed over the stream; the panel fixed at the foot | the detail column | 1 to 9; Y, N; Return to confirm an armed risky answer; R, C, P; E; S (J272); J, K; Space, Shift-Space |
| Reply sheet; No, then chat sheet; steward condition | one line, its cap, the question above it | `POST /items/{id}/reply`, `/chat`, `/answer` | sheet over the item | sheet | Cmd-Return sends; Esc |
| Undo strip | the write, Undo for the hold, then the outcome for 2 s | `DELETE /holds/{id}`; the outcome from `hold` and `item` events | top of the next item | top of the detail | Z |
| Chat | messages, folding, the live line, dividers, delivery lines, Send again, the pinned answer bar, Yes and No chips, composer, Done for now, the command and control confirmations | `GET /chats/{id}/messages`; `POST /chats`, `/chats/{id}/messages`, `/resend`, `/done` | pushed | detail column | Cmd-Return; Cmd-Shift-Return sends and goes on; E; S (J272); Esc leaves the composer |
| Pane | the session's pane, read-only, every 2 s; Copy gives the attach command | `GET /sessions/{id}/pane` | pushed | detail, or the inspector | P; Esc |
| History | days, reasons, search, Mark unread, Undo of a steward decision, the day's line, the reconciliation footer, the Recently Answered filter | `GET /history`; `POST /items/{id}/read`; `POST /decisions/{s}/{d}/undo` | its own root | list column | `/`; Return |
| Fleet | header line; Needs you; stewards and conductors; topics; sessions by host; staleness | `GET /fleet`, again every 30 s and on a `fleet` frame; `GET /sessions?ids=` for rows on screen | its own root | list column, with a table that sorts | J, K, O, C, P |
| Session detail; steward detail; topic | the word and reason; open items as panels; last response; pane; composer. A steward's STATUS, questions, decisions, Digest, DIGEST.md on demand | `GET /sessions/{id}`, `GET /stewards/{name}`; `POST /stewards/{name}/digest`; `POST /chats` | pushed | detail column | C, P; Esc |
| Inspector | the selected item's session: status, last response, pane | as session detail | not shown | a fourth pane, toggled | I |
| Health | the freshness line's segments whole; device alarms first, each with Acknowledge; sources; writes and the breaker's state; the router copy and its capabilities; the notifier and push; this device (id, key fingerprint, storage, bundle) | `health` from sync and frames | pushed | detail column | |
| Router review | commits, files, diffs, Approve for the head | `GET /router`, `POST /router/approve` | pushed | detail column | |
| Settings | the hold (0 to 5 s); the full-swipe switch; the device list, read-only; storage; web push for this browser; the Home Assistant path's state, read-only; install hint; Reload when an update is ready; the time log's export | `GET /push`, `PUT` and `DELETE /push/subscription`, `POST /push/test` | its own root | detail column | |
| Command palette; key map | any action, session or item by id; the map | `GET /fleet` for sessions | sheet | centred | Cmd-K; `?` |
| Update ready; offline | 9.3; 7.4 | | a segment of the freshness line | the same | |

Not carried over: the builds review and the refresh request (`GET /builds`, `POST /builds/approve`, `POST /refresh`), the build's expiry lines, Approve and Revoke on the roster, the breaker's Clear, the QR scanner, the Local Network prompt.

*Note of 2026-12-18 (CC-213): a chat's list stands still under a mouse at rest.* The scroll rule of the system design's S7.2 keeps a list that stands at its end at its end: when a message joins, a delivery line changes, a question is pinned or a panel collapses, the list is brought to its end again. That rule yields to John's rule of the resting pointer, which the chat's bottom already kept (`web/src/core/chat/ground.ts`: "If there is a button under my cursor, there should never, ever, be any way in which the content under that cursor can change without me explicitly changing it"). While a mouse rests on the chat's list, nothing that hera brings moves the list: no move to its end is made, the place is kept of a list at its end as of one scrolled back, and where a browser would itself bring the list back, more of it showing or less of it drawn, the list's end is made taller by what the list lacks and the offset put back before the page is painted. A mouse rests on the list from the event that tells of it there until it leaves the list, by place as on the bottom's ground: a move within the list ends nothing, and no time does. A list that stood at its end then owes its end, and goes there as the mouse leaves the list. Nothing of his own waits: the chat's opening and his acts go to the end at once, what the page draws in the 300 ms after them, after a key of his, or around a write of his, follows as before, and his scroll is judged as ever. A finger rests nowhere, so a phone's list follows its end as it did, the on-screen keyboard among it. A list John scrolled back is left where he reads, as before, and every chat opens at its end (J226). What he sees of a message that joins meanwhile: nothing moves, the message is drawn under what shows, and the chat has no sign for it; it is in sight once the mouse has left the list (the contracts' CC-213; `web/src/core/chat/scroll.ts`, `web/src/ui/chat/listScroll.ts`).

*Note of 2026-12-18 (CC-217): the Inbox's numbers count a row from the frame that draws it, and the room at the list's foot is let go where it is all that shows and no pointer rests on the list.* The stream's list keeps a Positron item's row off its drawing until the row's text is in hand, 3 s at the most, and the page's title, the Inbox entry's badge, the list's heading and the sections' headers counted the item meanwhile, one over the rows drawn (audit-53 Q4(a), against J126). The list now says which rows it keeps off, the screen tells the stream's model as each drawing is committed, and those numbers are counted without them; the tab's icon is told at the same moment, and the count by which the pane beside the list is cleared still holds such an item, whose row is on its way. And the room by which the list keeps its extent when rows leave it scrolled: a taking that took the rows shown and brought one new row left that row above a screen of blank room (audit-54b N2). Such a room, with nothing of the list in view over it, is now let go, but only where no pointer rests on the list, by the rule the screen lets the rows of what was go by: let go under a mouse at rest, the rows that are left came down under it, a live row where a taken one had stood (audit-60 F1). Under a pointer at rest the room stands and is let go the moment the pointer rests there no more; the open filter panel's foot and any part of a row in view hold it as before. And a pointer that has not moved rests where it was through anything the page draws over the list (audit-60b, 2026-12-19): an engine's word that the mouse left the list for a sheet, at a point inside the place the list shows, is no leaving of his, where the key map or the palette, opened and shut over a mouse at rest, had let the room go, or a row of what was, and left a live row under the mouse. `web/README.md`, "The list since J91 and J100", has both, with the cases that hold them and what is still open.

*Note of 2026-12-17 (J239): a form's row has its question's options as buttons.* A form of several questions that the gateway serves whole (J221; the contracts' C8.30) is answered on its own screen, and its row in the stream answers nothing. Its row listed the options of the form's question in plain words. John: "Why even show me the names of the options on the left in the inbox pane if they're not going to be clickable?"; and his choice: "The option names become buttons. A tap opens the form's screen with that option already chosen for its first question; you answer the rest and Submit there." The row shows the options of the question it reads as buttons, where that question takes one option. A press, and 1 to 9, Y and N on the selected row, send nothing: the option is kept as that question's answer in the page's memory, and the item's screen opens at the form's next question. A reader of the page hears `Open the form with 1: Moss green chosen`. The row does not change as he answers on the form's screen, so the list stands still (CC-202; `web/README.md`, "A form answered whole, since J221").

**Routes, and what a browser may keep** (Drafter, E16; Call, D17). The path names only the root or an opaque tag: `/stream`, `/item/<tag>` (a chat is an item and opens by its tag), `/history`, `/fleet`, `/health`, `/settings`, `/pair`. The title is the client's own words and counts: the count first, `(9) Inbox`, and `(9) Positron item` on a Positron item's screen (design 13.13), with no parentheses while the count is 0 or not yet known. (J224, John, 2026-12-14: "Add inbox count badges to the web app so that I see it in the tab title in, for example, Firefox". Until then the count came last, `Inbox (9)`, where a narrow tab cut it off, and a Positron item's title carried none, which on the desktop's two panes was most of the time.) Back, the browser's and the phone's edge swipe, is the way back to the list: every push of a screen is a history entry.

`history.state` holds identifiers only, never text: an item id, a session id, a steward's name, a topic's name, and a screen's own numbers, such as a scroll offset. These four are identifiers of C0.5 that every stored form of an item already carries, a Positron item's too: its id, `asker.session_id`, `asker.steward` and `asker.topic` are outside C1.6's text set, and a withheld row shows them before any text is fetched. It never holds a title, an ask, an option, a message, a context, a command, pane text, a draft or search words. So every deeper screen survives a reload and a discarded tab: it reads its identifier and fetches what it shows again, the fleet included, which is kept in memory only (C1.6). No screen falls back to its root for want of an identifier. Two things are not restored, because they are text: the History's search words, and an open sheet's text, which returns only as the draft that 7.3 allows, and so not at all for a Positron item.

**A tag that the page does not hold** (Call, D14). `/item/<tag>` resolves in this order: an item of the cache with that tag; else `GET /v1/items?tag=` (5.6 row 17), after which the screen loads the item whole by its id; a 404 opens the stream with `No item for that link.`; offline, with no cached item of that tag, the stream with `Offline: that item opens when hera answers.` A chat between turns opened in a second tab, a web push replacement's tap and a Home Assistant card of an item since answered all arrive this way.

**What the browser cannot do as the native app did**

| Native | In the browser |
|---|---|
| Swipe actions on rows | Kept on touch, by pointer events with vertical panning left to the browser; the same four guards (routine only, the label before release, the hold, the measurement). A swipe that starts at the screen's left edge is the browser's Back, so the leading swipe starts inside the row. Without touch: the row's hover buttons and its context menu |
| Haptics | None on iOS (browser fact). The strip's line and the button's filled state carry the confirmation |
| Shake to undo | None. The strip's Undo, and Z |
| Dictation as the sheet's first control | The keyboard's own microphone |
| The system share sheet; Copy | `navigator.clipboard.writeText` on a tap; no share sheet |
| Background refresh; the badge between visits | None while closed, unless web push is on for that browser, whose payload carries the badge count. Open, the badge is set at each sync by the Badging API where the browser has it (an installed app); in every browser the count is in the title and, since J228 of 2026-12-16 (John: "I'm also not yet seeing badges or notifications from Firefox"; a pinned tab shows its icon and no title), drawn on the tab's icon: the page's own icon on a canvas, a red disc at its upper right with the title's count, 1 to 99 and then `99+`, set on the icon's link as a PNG `data:` URL, and the link's own address again at 0 (`src/ui/tabIcon.ts`; the web README, "The count on the tab's icon") |
| Opening by a notification's link | Web push opens the installed app. A Home Assistant notification opens the link in a browser (10.1) |
| The cover in the app switcher | On `visibilitychange: hidden` the page draws a cover and drops Positron text; whether the system's snapshot is taken after that is the browser's (best effort; a device row) |
| Drop on screen lock; the Mac's 10-minute idle purge | Dropped when the page is hidden, on `pagehide` and `freeze`, and after 10 minutes with no key or pointer input, on every device. A page restored from the back-forward cache fetches again |
| Windows of their own for a chat or the Fleet | A second tab or window of the origin, by the browser's own command: a supported daily mode (7.8). There is nothing to restore or close |
| The menu bar | None. Every command is on screen and in the palette |
| Cmd-1, Cmd-2, Cmd-3; Option-Cmd-I; Cmd-F; Cmd-Z | A tab's browser keeps Cmd-1 to Cmd-9 and Option-Cmd-I (browser fact). So: `G` then `I`, `R` or `F` for Inbox, Read and Fleet; `I` for the inspector; `/` for search, leaving Cmd-F to the browser's find; `Z` for Undo, leaving Cmd-Z to text fields. Cmd-1 to Cmd-3 also act where the page receives them, as in an installed window |
| VoiceOver's doubled hold | The page cannot ask whether a screen reader runs. The hold's setting gains `Double the hold`, off by default (Drafter, E17) |
| VoiceOver custom actions on a row | Each row's actions are real buttons inside the row, named and reachable; the strip is an `aria-live="polite"` region |
| Dynamic Type to AX5 | The browser's text size and zoom: sizes in `rem`, the panel stacks from 200% text, the Context button as designed (6.2) |
| Face ID on roster acts | The acts are the terminal's |

A bare key acts only while no field has focus, takes no automatic repeat (`event.repeat` is ignored), and under an open sheet only Esc reaches the screen behind it, as the design's key map has it.

## 9. The installable app and offline

### 9.1 Manifest

`name` "Agent Inbox", `short_name` "Inbox", `id` "/", `start_url` "/stream", `scope` "/", `display` "standalone", icons of 192 and 512 pixels and a maskable 512, a 180-pixel `apple-touch-icon`. Light and dark bar colours come from two `theme-color` metas with media queries, since a manifest holds one. The PNGs are drawn once, in W5, by the existing script (`app/scripts/make-icon.swift`) and committed under `web/public/icons/`, because the script leaves main with `app/` (Drafter, E18).

Installing: Add to Home Screen on the iPhone and the iPad; Safari's Add to Dock or Chrome's Install on the Mac; a plain tab works too (D7). **Each installed app from Safari is a device of its own**, on iOS and on the Mac, with its own storage and so its own pairing (D7 states iOS; the Mac is a browser fact). Chrome's installed app shares its profile's storage and pairing.

### 9.2 The service worker's caching rules

| Request | Rule |
|---|---|
| Install | fetch `/build.json`; put every file it lists (the hashed assets, the manifest, the icons) and `/index.html` into the cache `inbox-<bundle id>` |
| Any method but GET; any other origin | not handled |
| A path under `/v1/` | not handled: the network, never a cache, the stream included |
| A navigation to a client route | the network's `/index.html`, within 3 s; else the cached one |
| `/assets/*`, `/icons/*`, the manifest | the cache, else the network; nothing is added to the cache at run time |
| `/sw.js`, `/build.json` | the network only |
| Activate | delete every cache whose name is not this bundle's |

Offline, the shell loads from the cache and the stream draws from IndexedDB (7.3, 7.5). The worker holds no API response, no key and no item.

### 9.3 Updates

- **The bundle id** (Drafter, E22). After `vite build`, `scripts/stamp.mjs` hashes the emitted assets (SHA-256 over the sorted lines of name and file hash), writes `dist/build.json` (`{"bundle": <64 hex>, "files": [...]}`) and puts the id into a `meta` tag of `index.html` and a constant of `sw.js`. The gateway reads `build.json` at its start and serves the id as `health.web.bundle` (5.6 row 11); the page reports its own id as `build=` on every sync (row 10).
- **Learning of an update.** A sync or a `health` frame whose `web.bundle` is not the page's own. The page then calls `registration.update()`, the new worker installs beside the old one and waits, and the freshness line gains `Update ready`, with Reload in Settings and Health.
- **Reloading without losing a draft.** Drafts are written to IndexedDB as John types, so a reload keeps them; a Positron draft lives in memory only and would be lost. A tab has nothing to lose when the stream's root is in front, no sheet is open, no hold is running, no composer holds text and the outbox is empty. Only then does it reload by itself; otherwise it waits for John's Reload, which names a Positron draft it would drop and asks first. Reload tells the waiting worker to take over. The controller then changes for every tab of the browser, and each applies this same test for itself (7.8).
- An old page against a newer gateway keeps working: the API changes by addition (C0.2), and its own files stay whole in its cache.

## 10. Notifications

### 10.1 Home Assistant: the link

The tap target becomes a page (Call, D8): `<origin>/item/<tag>` for an item and `<origin>/stream` for the summary.

| Where | Today | Change |
|---|---|---|
| `gw/notify/compose.py:35`, `:180-182` | two literals of the `agentinbox` scheme | built from `origin`, passed in; `fits` measures the longer link (`compose.py:64-68`) |
| `homeassistant/packages/agent_inbox.yaml:50` | `link_re` takes the scheme's two forms | `'^https://inbox\.vulcan\.lan/(?:item/[0-9a-f]{16}\|stream)\Z'` (the bar written plainly in the file): the production origin as a literal, so that the script still refuses every other address. John pastes the package again (his act) |
| `gw/devfleet/fakeha.py`, `hapackage.py` | render the package's own `problems` template with its patterns | the fake supplies `link_re` for the development origin in the pattern's place; a test proves the package's literal against the production link |
| Contracts | C7.1 (the link), C7.2 (the example bodies and the pattern's row), C12's H1 | amended |
| Tests | `gateway/tests/test_compose.py` (4 places), `test_fakeha.py` (2), `homeassistant/tests/test_ha_package.py` (5) | amended; two vectors more: an `http` link and another host, both refused |
| `homeassistant/secrets.example.yaml`; `homeassistant/README.md` steps 2 and 4 | the answer and report addresses name hera's LAN address and port 7443, verified against the gateway's own CA | `https://inbox.vulcan.lan/v1/ha/answer` and `/report`, verified against the Vulcan root, which Home Assistant's host must trust (Drafter, E19) |
| `gw/notify/notifier.py:91-100`; C7.7 | the named device must be of platform `ios` | 5.6 row 13 |

- **The intake's path** (E19). With the gateway on loopback, Home Assistant's two calls come through the same name and the same two hops. The gateway reads the caller's address as Vulcan's nginx saw it (5.6 rows 6 and 12), and `ha_host` is that address: what Vulcan sees when Home Assistant, which runs on Vulcan (`nixos/modules/services/home-assistant.nix:1390-1416`, by Appendix A's survey), calls a name that resolves to Vulcan. It is the same address that the vhost's `/v1/ha/` location allows (E7), so the request for the vhost states it and John writes it; `gw/config.py`'s rule for the key already takes a loopback address.
- **On the phone a tap opens a browser, not the installed app** (D8): iOS gives no way to open a Home Screen web app from another app. The phone's browser must therefore be paired, and `ha_iphone` names that pairing, since it is the one a notification leads to and the one whose revocation should stop the path (Drafter, E20).
- Whether the companion app hands an `https` link to Safari itself or opens it in a view of its own, which would have separate storage and so no key, is not in the repository (recon section 5). It is spike S5, John's device row, and the companion app's own setting for opening links decides it.
- Answering from a card's buttons needs no client and is unchanged.

### 10.2 Web push

**Turning it on.** In a browser's Settings, John chooses `Always, by web push`, one of the three choices of the setting `Notifications` (10.5; until J238, 2026-12-17, a checkbox of its own, `Web push on this device`); the tap is the user gesture browsers require. The page asks for permission, subscribes with the gateway's public key, and registers the subscription. On iOS the choice is offered only in the Home Screen app, the only place iOS allows it (browser fact); in a Safari tab the line `Install the app to the Home Screen to turn web push on` stands in its place.

**The calls**, new section C7.10, all signed with the device's key:

- **`GET /v1/push`** returns the device's own state:

  ```json
  {"vapid_public_key": "<87 characters, the 65-byte point in base64url>",
   "subscription": {"host": "web.push.apple.com", "endpoint_sha256": "<64 hex>", "created_at": "<timestamp>",
                    "last_ok_at": "<timestamp or null>", "state": "ok"}}
  ```

  `subscription` is `null` when the device has none; `state` is `ok`, `failing` while the device's outage is open, or `expired` (10.3). While push is not configured, 409 `push_off`.
- **`PUT /v1/push/subscription`** takes what the browser's `PushSubscription` gives:

  ```json
  {"endpoint": "https://web.push.apple.com/<opaque>", "p256dh": "<87 characters>", "auth": "<22 characters>"}
  ```

  and returns 200 with `GET /v1/push`'s body. It replaces the device's subscription. Refusals, in order: 400 `malformed` (a body out of shape; an endpoint that is not `https`, holds a user, a port or a fragment, or passes 2,048 characters; `p256dh` that is no point on P-256; `auth` that is not 16 bytes); 409 `push_off`; 422 `push_host_refused` (a host outside the allow-list). The endpoint is a bearer address: it is kept in the store and never logged; logs and the audit hold its host and its SHA-256.
- **`DELETE /v1/push/subscription`** returns 200 `{"subscription": null}`, and drops the device's rows of the queue and of its cards (10.3).
- **`POST /v1/push/test`** sends one notification, `Agent inbox` and `Notifications are on for this browser.`, to the device, at most once a minute (429 `rate_limited`); 409 `push_off`; 422 `no_subscription`.
- A device's revocation deletes its subscription in the transaction that revokes it.

**The store**: three tables, given to the column in 10.3. Each subscription's making and removal is an audit record, `push-subscribe` and `push-unsubscribe`, with the host and the endpoint's hash.

**Configuration: whole or absent**, as Home Assistant's is (C7.6). Push is on while both exist:
- the VAPID private key, kept as the other secrets are (D8): in production the login keychain's item `agent-inbox-vapid-key`, read once at the start through `/usr/bin/security`, as the tag key is (design 18); in development the file `vapid-key` in the state directory, mode 0600. `agent-inbox vapid new` prints a new key for John to store; nothing writes it for him. A new key voids every subscription, and each browser, seeing another public key than the one it subscribed under, subscribes again at its next open;
- `push_contact` in `gateway.toml`: the VAPID `sub`, an `https` or `mailto` address that the push services will see. It is John's to choose (section 16, question 4).

**Sending.** Which items notify, when and at what level is the one policy's; how a decision reaches this carrier, its queue, its outage and the day's count are 10.3's. What is particular to a push is this:

| Part | Rule |
|---|---|
| Payload | compact JSON, at most 3,000 bytes, the bound the webhook's body has (`compose.py:24`): `{"v":1,"kind":<kind>,"tag":<16 hex>,"title":<string>,"body":<string>,"level":<level>,"path":"/item/<tag>" or "/stream","badge":<int>,"at":<timestamp>}`, `kind` one of `item`, `replacement`, `summary`, `test`. Title and body are the ones `compose` makes for Home Assistant, the unfit line and a Positron item's placeholder included (design 13.13): the card is drawn on a screen and kept by the system, whatever the transport hides |
| Encryption | RFC 8291, `aes128gcm`, one record: a fresh P-256 key and a 16-byte salt for each message, ECDH and HKDF-SHA-256 from the subscription's `p256dh` and `auth`, AES-128-GCM, with the `cryptography` library the gateway has. Test: the RFC's own Appendix A values, known answer |
| VAPID | RFC 8292: a JWT signed ES256, `aud` the endpoint's origin, `exp` 12 hours on, `sub` `push_contact`; `Authorization: vapid t=<jwt>, k=<public key>`; one token for each audience, reused for an hour |
| Headers | `TTL: 86400`; `Topic: <tag>`, so the service keeps one undelivered message for an item; `Urgency: high` for active and time-sensitive, `low` for passive |
| Hosts | an endpoint's host must be `fcm.googleapis.com`, `updates.push.services.mozilla.com`, or end in `.push.apple.com` or `.notify.windows.com`; the development gateway also takes the fleet's fake on loopback, over `http`. No redirect is followed; one attempt is capped at 10 s |
| Answers | 201: accepted. 404 or 410: the subscription is gone (10.3), and the page subscribes again at its next open if the permission stands. Anything else, a timeout or no route: not accepted, and tried again after C7.9's waits, a 429's `Retry-After` kept where it is longer. The log names the host and the status, never the endpoint or the body |
| Outage | Each device's own, by the sender's rule (10.3). The notice `pipe:push-down:<n>`, `Web push down since <time>`, time-sensitive, is open while every device that holds a subscription is in its outage, and clears with the first 201. `notifier.push` in health: `{"state": <state>, "devices": <n>}`, the state `off`, `ok` or `down` |
| Levels | The web has none. `passive` is shown with `silent: true`; `time-sensitive` with `requireInteraction: true` where the browser honours it. No web push breaks through a Focus: stated as a limit |

**In the service worker.** On `push`: decode the payload, check its shape and its `path` against the two forms, and call `showNotification(title, {body, tag, silent, requireInteraction, data: {path}})`; then set the app badge from `badge` where the API exists. Every push shows a notification, since browsers end a subscription that pushes silently (D8). On `notificationclick`: close the card; focus an open window of the origin and tell it to open the path, else `clients.openWindow(path)`, which opens the installed app where there is one (browser fact).

**Withdrawal** (D8). When an item closes, a `replacement` goes under the same tag to each device whose card of it may stand, and to no other (10.3): the row's title and one line of C11.5, silent. No clear is sent to a push device, since a clear would be a silent push. A card without buttons is harmless when stale: its tap opens the item as it stands, found by its tag (5.6 row 17). So a web push card of an item resolved elsewhere stays as a quiet line until John clears it, the same shortfall against "disappears" that the design accepts for Home Assistant (9.7). *Changed 2026-12-21* (John's J261: "I do not ever want to receive notifications that an answer has been submitted. Just don't."; the contracts' CC-232): Apple's web push shows every push as a new banner, the quiet line too, so only a close that failed, an answer refused or a goal draft's Confirm not done, is sent its line. Any other close is sent nothing, and the card is taken away by the device itself: each push names in a tenth key, `stale`, the tags of the device's cards that stand for items which closed with no line, and the worker closes those it shows once the push's own card is shown. *Changed again 2026-12-21* (CC-232's second round): a close that left his own answer unsent at its own moment, `Not sent` by the dialog's timer or `Uncertain` by a row that went elsewhere, failed too, and is sent the receipt's line, but not a whole review that its walk found confirmed at the terminal, his own act (the contracts' CC-232, third round); the worker sets the badge before it takes cards away; and a page that runs, shown or hidden and listening, takes away the card of each item it sees close well, by tag and whoever raised it, as it sees the close (10.4), letting go of what a round gathered when that round goes by a resync. Neither taking away is verified in WebKit, where Safari has not merged notifications by tag (WebKit bug 258922) and `getNotifications()` and `close()` were long unreliable on iOS, until John's rows `JW6.3` and `JW6.4` are run. And with no push for a close that went well, the app badge waits for the next push or a page: the Dock's reads high until then, and an iPhone's Home Screen app lags after every such close, since iOS runs no page in the background; that is a known limit with no fix under J261 on Safari, and John's J262 ("Stay silent") keeps the close silent all the same: the badge may lag until the next push or until a page runs.

**Per-device settings.** Web push is per browser: on or off in that browser's Settings, with its state and Send a test. The Home Assistant path is one switch for the phone and the Watch, John's configuration at hera (C7.6), shown read-only in every browser's Settings with the name of the device `ha_iphone` names. The intended use is Home Assistant for the phone and the Watch and web push for the Mac (D8); turning web push on in the phone's Home Screen app as well would ring the phone twice.

### 10.3 One policy, two carriers

**The principle** (Call, D13). The policy decides once for an item that a notification is due, of what kind and at what level, exactly as today. Each carrier delivers that decision by itself and keeps its own delivery state. The carriers are Home Assistant, and each paired device that holds a push subscription. The notifier is on while any carrier is on. Push alone, with Home Assistant unconfigured or its named device inactive, is a whole configuration in which everything below holds.

**What stays the policy's, once for all carriers** (`gw/notify/policy.py`): an item's arrival, its 20 s and the hold for presence (`ha_arrivals`); the day's mode; the host's and the scanner's outages; a group's window and its places (`meta.ha_windows`); the steward's re-page; the summary owed in `health_only`. Their tables and keys keep their names.

**What each carrier keeps for itself.**

| | Home Assistant | A push device |
|---|---|---|
| Its queue | `ha_queue`, as today | its rows of `push_queue` |
| What stands under a tag | the tag's `notifications` row, as today (`gw/notify/sender.py:295-330`) | its row of `push_cards` |
| Delivery | `Sender`, unchanged: in order, one at a time, again after 5, 10, 20, 40 and then every 60 s (C7.9) | the same rules over its own rows |
| Its outage | open after 120 s unaccepted, or at a start with rows queued; ended by an acceptance or an empty queue (`sender.py:380-415`) | the same, kept in its `push_subscriptions` row; a start opens none |
| Its notice | `ha-down` and `ha-unsent`, as today | `push-down`, open while every device that holds a subscription is in its outage |
| What it sends | cards, replacements, the summary, clears | cards, replacements, the summary; never a clear |
| Its end | C7.7's rule for the named device | a 404 or 410 from the push service: the subscription reads `expired`, and its queue and cards are dropped |

**How a decision reaches the carriers.** What the policy queues with, `ctx.notifier.sender`, becomes a dispatcher with the sender's interface; Home Assistant's `Sender` stands behind it unchanged.
1. **A due item's card** (`fall_due`, `policy.py:354-396`) is queued for each carrier.
2. **A join of the summary by the decision** (the mode, a full window, a host's or the scanner's outage): the item's `notifications` row reads `summarized`, as today; each push device takes a `push_cards` row `summarized`, and each carrier's own summary is queued. A device's summary row is its `push_cards` row under the summary's tag, `item_id` null, by which `health_only`'s hour is kept for it.
3. **A re-page** (`repage`, `policy.py:506-538`) is decided once, where any carrier has given the item a card of its own, and queued for each carrier whose own row is other than `summarized`.
4. **A withdrawal.** Each carrier deals with a close itself, once, where its own card may stand, its row `sent` or `replaced`. Home Assistant's is `withdraw`, unchanged (`policy.py:661-693`): the line, then a clear, stamped in `ha_arrivals.closed_at`. A push device's is the line alone, stamped in its row's `closed_at`. So a replacement goes to a push device only where that device was sent the card.
5. **Home Assistant's alone**, never queued for push: clears; a changed item's fresh card (`refresh_changed`, `policy.py:540-576`), which exists to keep buttons true to their text, and a push card has none; the line of an answer given from a card; the card behind a refused tap; what a turning on owes the iPhone.
6. **The notice of a carrier's own outage** is never queued for that carrier, which cannot carry word of its own failure: today `level_of` keeps `ha-down` from every send (`policy.py:108-118`). That test moves to the dispatcher, so the other carrier, where one is on, carries it: word of Home Assistant's failure reaches the Mac by push, and `push-down` reaches the phone. With one carrier the notice is sent nowhere, as today.

**A carrier's outage does nothing to the other.**
- At the decision, the first clause of `concerned` (`policy.py:160-162`), today "Home Assistant's outage concerns every item", becomes: every carrier that is on is in its outage or within 180 s of its return. With one carrier that is today's rule.
- A carrier in its outage or its return, while another delivers, takes no first card of a blocking item: the item joins that carrier's summary and no other's. For Home Assistant that is `join_summary` on its own row and its own queue, as `join_queued` does at an outage's opening (`policy.py:439-471`); for a push device, its `push_cards` row `summarized`. Time-sensitive cards, re-pages and replacements stay queued, as today.
- Each summary counts its own carrier's joined items that are still in the unread stream: Home Assistant's, the `notifications` rows that read `summarized`; a push device's, its own such rows.

**The day's count** is taken where today's code takes it: at an acceptance (`sender.py:325`), not at the decision. While Home Assistant is a carrier it is Home Assistant's count, unchanged: each notify body it accepts, and nothing that a push device accepts, since the count exists for the relay's limit (C7.8). While push is the only carrier it takes each decision once, at its first acceptance by any device: the rows that one decision makes share a `decision` number, and the first one accepted clears `counts` on the rest. The thresholds of 300 and 450 govern both cases (Drafter, E25).

**`notified` on the wire** (C1.2) is set by the first acceptance by any carrier, or by a join, as today. Its seven fields stay the `notifications` row's. Home Assistant's acceptance and a join write that row as they do now. A push device's acceptance of a card writes it only where the tag has no row yet: `result` `pushed`, a new value, with the card's `level`, `buttons` `[]`, `count` 0, and `first_at` and `last_at` the acceptance's time. A row that exists is left as it is. Home Assistant's rules read `pushed` as they read no row: no body of its own stands (`count` is 0), nothing is withdrawn from it, and its own later acceptance makes the row `sent` (Drafter, E24: the row is at once the wire's record and Home Assistant's own state, which `_card_stands`, `join_queued`, `repage`, `refresh_changed`, `withdraw` and `turn_on` read, so a push acceptance may not rewrite one that exists).

**Turning on** (`turn_on`, `policy.py:190-245`). The device the notifier is "on with", `meta.ha_on_device`, is `ha_iphone` while Home Assistant is a carrier and the word `push` while push is alone; a change between them is a turning on, under today's one rule: what is in the stream is settled and never notified. A device that subscribes while the notifier is on begins with an empty queue and no cards, and is sent nothing that fell due before.

**The store, to the column** (schema version 10; times are Unix seconds):

```
push_subscriptions (device_id TEXT PRIMARY KEY, endpoint TEXT NOT NULL, p256dh BLOB NOT NULL,
  auth BLOB NOT NULL, created_at REAL NOT NULL, last_ok_at REAL,
  state TEXT NOT NULL,              -- ok | failing | expired
  outage_open INTEGER NOT NULL, failed_at REAL, ended_at REAL)

push_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, device_id TEXT NOT NULL, tag TEXT NOT NULL,
  what TEXT NOT NULL,               -- item | replacement | summary | test
  level TEXT, line TEXT, wanted_at REAL NOT NULL, attempts INTEGER NOT NULL,
  next_at REAL NOT NULL, first_failed_at REAL,
  decision INTEGER NOT NULL, counts INTEGER NOT NULL)

push_cards (device_id TEXT NOT NULL, tag TEXT NOT NULL, item_id TEXT, level TEXT,
  first_at REAL, last_at REAL, count INTEGER NOT NULL,
  result TEXT NOT NULL,             -- sent | replaced | summarized
  closed_at REAL, PRIMARY KEY (device_id, tag))
```

`push_queue`'s columns from `tag` to `first_failed_at` are `ha_queue`'s (`gw/store.py:109-111`), `line` a replacement's code and values as there. The three outage columns are for a device what `meta.ha_outage` is for Home Assistant, and `state` reads `failing` while `outage_open` is 1. `meta.notify_decision` numbers the decisions. A revocation, a `DELETE` of the subscription and an expiry remove the device's rows of `push_queue` and `push_cards` in one transaction.

**What changes in `policy.py`**: the one clause of `concerned`; `level_of`'s test for `ha-down`, which moves to the dispatcher; `join_summary` takes the sender it queues with, so that `join_queued` queues Home Assistant's summary alone; `repage`'s test of "has had a notification of its own"; the device of `turn_on` and `on_with`. `fall_due`, `_place`, `take_place`, `withdraw`, `refresh_changed`, `say_outcomes` and the summary's making are untouched. The dispatcher, the push sender and its withdrawal are new code in `gw/notify/push.py`.

**In the contracts**: C7.5 gains the three tables and `pushed`; C7.8 the carriers' clause, the re-page's test, the day's count for push alone and the turning on's device; C7.9 the push carrier's queue, outage, notice and withdrawal. Every sentence they hold stays true of Home Assistant as the only carrier.

### 10.4 Notifications raised by the loaded page (J224)

*Added 2026-12-14.* John's word: "I also want you to use browser notifications so that when that page is loaded and running in Firefox, I will receive notifications about new inbox entries when they appear." Web push (10.2) needs a subscription at the browser vendor's push service, and no browser of his has held one. This asks nothing of the gateway and of no push service: a loaded page reads its own list and raises a notification itself. No endpoint, no payload and no gateway setting belong to it.

- **The switch.** `While an Inbox tab is open`, one of the three choices of the setting `Notifications` in Settings (10.5; until J238, 2026-12-17, a checkbox of its own under web push's block, `Notify here while this page is open`), not chosen until he chooses it, for each browser by itself: the one boolean `notify_here` of the settings record (7.3), and nothing else is kept. Choosing it asks the browser's permission from the press itself. A denied permission reads `Notifications are blocked for this site in the browser's settings`. A browser without notifications, without service workers, or that refused the page its registration is not offered the choice.
- **What raises one.** An item that becomes a row of the Inbox, by the list's own rule for a row, raises a notification when the switch is on and the permission granted, this browser holds no subscription of web push (10.5, "Never both"), the page has drawn its list before, the row did not come back by his own act within the page (an item this device had a write out to within the last 5 s: a row his Undo or the gateway's refusal gave back, one that returns as he looks away from his press), and he is looking at no page of the Inbox in this browser. A row that comes by an event of the live stream raises at once, one notification of its own. The 5 s are short on purpose (the review of 2026-12-15; they were 60 s): a session that asks again after his Reply, and a form's next question that comes later than that, make the same item a row again, and that is news. The writes that mark their item so: an answer (a tap, a swipe, a form's Submit, an answer queued while the gateway is not heard), a Reply and a No-then-chat on a question, Mark read, Not a question, a batch's Mark read, Drop, and a chat's Done for now; an Undo lets the mark go in the update that gives the row back. A chat's own message marks nothing, nor do More, Digest, Mark unread and the decision log's undo: the chat that is a row again at its session's reply is always new, and so is a row those bring back.
- **A catch-up.** A row that a catch-up brings raises too, when that round ends and the gateway is heard again: the engine's sync after a lost connection or after the page was hidden, and the replay of a stream that a hidden page's listener asked anew (7.4's note). A background tab's stream is asked anew often, and a row that came in the gap would else be lost for good. New is what the page had not known as a row. Three rows or fewer raise one notification each; more raise ONE for them all, `Agent inbox` over `{n} new items are waiting`, with no word of any session, under a tag of its own; a press on it opens the stream, and it goes when he looks at a page of the Inbox. Three rounds raise nothing: the first, before the gateway was ever heard by the page; one that went by a resync; and the replay of the first stream a hidden page's listener asks.
- **Looking at no page.** He looks at a page while its document is visible and has the focus. Each page holds the Web Lock `looking`, shared, for as long as it is looked at, and a page about to raise asks for that lock exclusively without waiting: it is free only while he looks at no page of the Inbox in this browser. A lock and no message on the tabs' channel, since the browser lets a closed tab's locks go, and a closed tab says nothing. So one looked-at tab keeps every other tab quiet; with none looked at each tab raises and the tag makes one notification; and when the looked-at tab is closed the next row raises.
- **A hidden page.** By 7.4 a hidden page's engine gives its stream up. While the switch is on and the permission granted, a hidden page listens to the stream all the same, for its notifications alone (7.4's note of 2026-12-14): a row that comes while the tab is in the background raises its notification, and one that leaves loses it. The line under the choice says so in his terms: `The page raises them itself while a tab of it is open and you are looking elsewhere. That tab stays connected to hera in the background, and no notification leaves this device.` Since J238 it stands under the choice whether or not that choice is the one chosen, as what the choice means (10.5); until then the line read `While this is on, this tab stays connected to hera in the background, so that it can tell you when something new waits.`, and was not drawn where the browser refuses the permission. The listening begins as a shown page goes hidden, and as a page opens hidden; never in the middle of a hiding, as where the switch is turned on in another tab meanwhile, since the shared cache's cursor may have moved since this page's rows were last said (such a page listens from its next hiding). A permission withdrawn in the browser while the page listens is read again at the next item the stream brings, and the stream is given up then. The rows the page syncs when it is shown again are known to it already and raise nothing; the notifications raised meanwhile stand until their items are opened or leave.
- **What it says.** A personal item's: the session's title and the row's line, as its row shows them, the line cut at 500 code points. A Positron item's: `Agent inbox` and `Positron item`, the two lines a push's card of such an item is shown with, and no word of the item, of its session or of its host, whether or not the page holds its text (design 13.13). The tag is the item's notification tag (C7.1), so two tabs of one browser show one notification and a later one of the same item replaces its own.
- **A press.** The notification is raised through the service worker's registration with a push card's data, `{"path":"/item/<tag>"}`, so the worker's one `notificationclick` handler serves both (10.2, "In the service worker"): it tells an open window the path and brings it forward, and the page opens the item after its own check. The data carries `"by":"page"` besides, which that handler does not read: by it the page takes away its own notifications and never a push's card, but for the card of an item that it sees close well, which it takes away by the tag alone, whoever raised it (10.2's Withdrawal; CC-232's second round).
- **Taken away.** When its item is a row no more, when its item turns Positron while it is a row still (a card raised with a personal item's words may not outlive the turn, contracts C1.6; a card raised after the turn is made of the item as it is held then, the fixed lines), when he opens the item, at each time the gateway is heard anew for items that are rows no longer (a page loaded anew holds no memory of what the page before it raised), at a page's load for every row it finds to be a Positron one, in its first rows or at its first sync, where the card under the row's tag says anything but the two fixed lines (a page loaded anew holds no memory of the words either, so it reads what each of its own notifications says: one of a session's words was raised before the item's turn and goes, and one of the fixed lines stands; the audit of 2026-12-16, finding 3), and all of them when the switch is turned off. A revocation's wipe closes every card of the registration, as before (10.2).
- **Not built.** No sound setting, no per-kind choice, no coordination between tabs beyond the tag and the lock `looking` above: no tab is chosen to raise for the others, and each tab that follows the stream raises under the one tag. The installed app's badge is as it was.

### 10.5 One choice of three (J238)

*Added 2026-12-17.* John's word, of the two checkboxes that 10.2 and 10.4 put in Settings: "It sounds like it should either be neither selected or one selected, but never both. If that's the case, why isn't it just a drop-down with 3 options?" He is right, and both on gave nothing he wants: two senders for one item, the page's own notification and the gateway's card under the item's one tag, and a row that showed its own notification and was counted in the gateway's summary card besides (10.3). So a browser's notifications are one setting.

- **The setting.** `Notifications`, in Settings, for each browser by itself, a choice of three:
  - `Off`.
  - `While an Inbox tab is open`: the page's own (10.4). Under it: `The page raises them itself while a tab of it is open and you are looking elsewhere. That tab stays connected to hera in the background, and no notification leaves this device.`
  - `Always, by web push`: the subscription the gateway sends to (10.2). Under it: `hera sends them through this browser's push service (Mozilla's for Firefox, Apple's for Safari, Google's for Chrome), encrypted to this browser, even with no Inbox tab open.` Under that, while it is on, the subscription's host and state as the gateway served them, and `Send a test`.
- **Radio options, not a drop-down.** The three are drawn one under another, each with the line that says what it means, so that every choice and its meaning stay in sight; a drop-down shows one. Each option is a button of the page that says it is one radio of its group and whether it is the one chosen, with a round mark before its words: Tab reaches each, as it reaches every control of the page (the parity rows KM.5 and D.13, held by `web/e2e/parity.spec.ts`), where of a group of the browser's own radio buttons it reaches one. Should he ask for a drop-down, it is a change of the drawing alone.
- **Nothing new is kept.** The choice drawn is read from what each already kept: `Always` while the browser holds a subscription (the push model reads `on`, or the gateway is not heard and the browser was found to hold one, so that an offline page does not read `Off`); else `While an Inbox tab is open` where the page raises its own, `notify_here` on and the permission granted; else `Off`.
- **A press** is the two models' own acts, in an order, and the browser's permission is asked from the press itself, with nothing awaited before the question:
  - `Always` subscribes and registers as 10.2 has it and, once the browser holds the subscription, sets `notify_here` off.
  - `While an Inbox tab is open` turns the page's own on and, only once they are on, ends the browser's subscription and the gateway's row of it. A permission that is denied ends nothing.
  - `Off` turns the page's own off, and then ends the subscription.
  - The subscription is ended only where the browser holds one or may: the push model reads `on` or `unknown`, or the browser, asked at the press, says that it holds one, as it may where another tab made it since this page last read it. The gateway is asked to remove no row for a browser that holds none.
- **A choice that fails** leaves each at what holds, which is what is drawn. A denied permission reads `Off`, under `Notifications are blocked for this site in the browser's settings` (10.4), or `Web push is blocked for this site in the browser's settings` where web push is the one choice offered. A subscription the gateway refused, or the browser would not make, reads what stood before, under the gateway's line where it gave one. A subscription the browser would not end is still held, so web push stays the one that is on.
- **Never both.** Whatever a press came to, where the browser holds a subscription once it is over, the page's own are turned off. And the page raises no notification of its own while the browser holds a subscription, whatever `notify_here` says: a page about to raise asks the browser at that moment, and no memory of its own, since another tab may have made or ended the subscription since. So a browser that was left with both on reads `Always` and is what it reads, with nothing written for it at its load; the gateway's cards are the only ones, and the choice he next presses makes the two one. Where the gateway has no push key it sends nothing, and the page's own are raised whatever the browser holds. A hidden page of such a browser still listens to the stream (7.4's note) until he has chosen, as it did; it raises nothing.
- **Only what the browser can do is offered.** Each choice is drawn only where its own model says it can be had: the page's own wherever 10.4 has a switch, web push wherever 10.2 has one, and `Off` with either. Nothing asks what the browser or the device is. In a tab on iOS the install line of 10.2 stands in web push's place; where the gateway has no push key, its line and what sets it up do (a control he cannot use is not drawn); and where neither choice can be offered and no such line stands, one line says `This browser cannot show the Inbox's notifications.`, where nothing was drawn before and he was left to guess. The choice of web push takes no press while the gateway has not said whether push can be turned on, and every choice waits while a press is carried out.
- **Unchanged.** The gateway, the calls of C7.10, the settings record's keys (7.3) and the service worker's handling of a push and of a click (10.2).

## 11. Testing

| Layer | Covers | How |
|---|---|---|
| Vitest | all of `core/`: the vectors of 7.2; the translated Swift tests; the storage modules on `fake-indexeddb`; the service worker's classifier and its push handler with a stubbed registration; the policy scans of 6.1 | Node, whose WebCrypto serves the signing and digest tests; no browser |
| pytest | the gateway's changes: the loopback mode, static routes, headers on every response, the client address rule, the device limit, the `web` pairing and comparison code v2, the terminal's breaker reset, the link, the intake's source in loopback mode, push (the RFC vector, the allow-list, each answer of the fake service, expiry, the queue, the outage notice); the carriers of 10.3: Home Assistant alone, where the existing suite passing unchanged is the proof that nothing moved; push alone; both, with each in its outage in turn; a replacement only to a device that was sent the card; the day's count in each case; the read by tag | the existing suite's ways |
| Playwright | the client end to end, under the real headers, against the development gateway and its fixture fleet: every row of section 8's table; the native runbooks' rows that section 13 assigns to each phase; offline and the outbox; update and reload; policy (P2, P5, P9) | below |
| John's devices | what no headless browser shows: section 15's device rows | by hand |

**How Playwright drives the development gateway.** A global setup makes a state directory in a temporary place, writes `gateway.toml` with `listen = "loopback"` and a free port, approves the router copy the README names, and starts `dev-fleet up`, `dev-fleet run` and `agent-inbox --env dev --state-dir <dir> serve` as child processes (`gateway/README.md:385-402`); a teardown stops them and `dev-fleet reset`s. Tests change the fleet with `dev-fleet set`, `menu`, `bind`, `later`, `declare` and `tap`, as the native runs did.

**Pairing a browser profile with no one at the terminal.** The development gateway takes no factor (C4.6), and `pair` reads its confirmation from standard input. The repository already pairs this way in a test: `gateway/tests/test_pairing.py:1094-1121` runs the wrapper as a child process with pipes, reads the link from its output, and writes `y`. The Simulator was paired the same way by hand, with `xcrun simctl openurl` (`gateway/README.md:402`). A worker-scoped fixture does the same for a browser: it starts `agent-inbox --env dev --state-dir <dir> pair --name pw-<worker>`, reads the `http://127.0.0.1:<port>/pair#<code>` line, opens it in a persistent browser context of the worker's own, clicks Pair, reads the six digits from the page, reads the same digits from the child's prompt, asserts that they are equal, writes `y`, and waits for the stream. A `CryptoKey` cannot be carried in Playwright's saved storage state, so each worker keeps its own profile directory and pairs once (browser fact; spike S1).

**Browsers and viewports.** WebKit and Chromium (Call, D5), each at 390 by 844 with touch and at 1,440 by 900 without: four projects. Headless; no Simulator and no screen.

**Two pages of one browser** (Call, D15). Four tests open two pages in one persistent context, one for each coordination of 7.8, each in the phase that owns its screen. The outbox (W2): both pages offline, an answer queued in one, both brought back, and the gateway takes one request for that answer id. Presence (W2): with one page hidden and one visible the gateway holds the device in front; with both hidden it holds one report of not in front, sent once. The pane (W4): the second pane view shows the other-window line and polls nothing; `Show it here` moves the polling, and the first shows the line. Updates (W5): after a rebuild, Reload in a page with nothing to lose reloads it, and the other page, which holds a draft in a sheet, stays, shows `Update ready` and keeps its draft.

**Staging is not a test target.** Playwright runs its own gateways on loopback and never uses the staging name. Staging is for John's device rows (section 13), which no headless engine replaces: Playwright's WebKit is not iOS Safari for standalone mode, the on-screen keyboard, visibility or push.

**Web push without a push service.** The fleet gains `dev-fleet push`, a fake service on loopback that records each call, decrypts it with the test subscription's keys, and answers 201, 404, 410 or 429 on command. A test stubs `PushManager.subscribe` to return a subscription whose endpoint is the fake and whose keys the test made. In Chromium the recorded payload is then delivered to the real service worker through the DevTools protocol and the card and its click are asserted; WebKit has no such door, so there the handler is covered by Vitest and by John's device row.

**States the fixture fleet cannot reach** (the native list is `app/README.md`, "What fixture mode cannot run") are reached by answering single API calls from the wire samples with Playwright's request interception; the request is still signed, and the page does not know the difference.

**Carried from the native checks**: the copy rule of `app/scripts/check-copy.sh` (no sparkles, no cheerful copy) as `web/test/policy/copy.test.ts`; contrast and target sizes by Playwright measurements at both viewports, light and dark; reduced motion by the media query.

## 12. Build and packaging

### 12.1 Scripts

In `web/`: `npm run build` is `tsc --noEmit && vite build && node scripts/stamp.mjs`; `npm run watch` is the same in watch mode; `npm test` is Vitest; `npm run e2e` is Playwright. `.npmrc` holds `ignore-scripts=true`.

### 12.2 How the gateway finds the bundle

`web_root` in `gateway.toml` names a directory that holds `index.html`, `build.json`, `sw.js`, `manifest.webmanifest`, `assets/` and `icons/`. In production the gateway reads the file table once at its start, refuses to start in `loopback` mode without a whole bundle, and serves from memory. In development it defaults to the checkout's `web/dist` and looks each file up as it is asked, so `vite build --watch` shows at the next reload. Types are fixed by extension: `.html`, `.js`, `.css`, `.json`, `.webmanifest`, `.png`, and since 2026-12-02 `.woff2`; any other file is not served.

### 12.3 The requests to the other repositories, and the packaging brief

Two repositories other than this one must change, each by a request to the session that owns it; nothing is switched but by John. The requests are written twice (Call, D12): **in W0 for the staging name**, so that the spikes and each phase's device row have something to open, and **in W7 for the production name**. Each is a file of this repository, `docs/requests/vulcan-vhost.md` and `docs/requests/hera-route.md`, which quotes Appendix A's pattern and section 4's rows; the builder writes them and the coordinator sends them.

| Request | To | Asks |
|---|---|---|
| Vulcan's vhost | the Vulcan repository's session | a module after A.3 with `services.nginx.virtualHosts."<name>.${hostPolicy.dnsName}"`, the name `inbox-dev` in W0 and `inbox` in W7: the two certificate paths (A.5); `recommendedProxySettings = false`; the upstream `https://hera.lan:<port>`, verified as A.3 verifies; `proxy_pass` with no URI part; `X-Forwarded-For $remote_addr`; the stream's settings of A.2; `access_log off`; `http2`; no `add_header`; the `/v1/ha/` location, `deny all` on staging and Home Assistant's address alone on production. With it: the name in `DOMAINS`, the module's import, a blackbox target and the ports line (A.5) |
| hera's route | nix-config's session | a route of `johnw.omlxProxy` with an `origin` port (A.4) to the gateway's loopback port: `{ path = "/inbox-dev"; port = 7444; origin = <P_route_dev>; }` in W0, and production's in W7. And two changes to the module, which it does not yet offer for a route: that this route's server admit Vulcan's address alone, and that it write no access log (section 4) |

**The packaging brief**, `docs/packaging-nix.md`, is brought up to date **in W7**, with the production requests, so that a packaged gateway can exist before the switch-over:

| Section | Gains |
|---|---|
| 1 and 7 | a second derivation, the bundle: `buildNpmPackage` over `web/`, `npmDepsHash` from the lockfile, `npmFlags = ["--ignore-scripts"]`, the install phase copying `dist/` (A.6); its store path is `web_root` |
| 2.2 | the listener mode: `listen = "loopback"`, one plain listener, no `lan` or `wg`; the two TLS listeners are no longer described |
| 3 | no `tls/` directory in `loopback` mode; a third keychain item, `agent-inbox-vapid-key`; the new `gateway.toml` keys `listen`, `origin`, `web_root`, `forwarders` and `push_contact` |
| 4 | John's acts of section 15's switch-over |
| 7 | the source is private for now (John, J18), where the brief says public (`docs/packaging-nix.md:282`): the `github:` input then needs a token in nix's `access-tokens` on hera, or becomes `git+ssh`, as the brief itself notes |
| 9 | the refresh LaunchAgent, marked as leaving with the archive (W8) |
| Open questions | 3 (the `hera-factor` build) stays; 6 and 13 close with the archive |

### 12.4 Playwright's browsers on hera

The repository gains a development shell for `web/` that provides Node and nixpkgs' `playwright-driver.browsers`, with `PLAYWRIGHT_BROWSERS_PATH` set to it and `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`; `@playwright/test` in `package.json` is pinned to the version of nixpkgs' driver, and a check in the global setup fails with both versions named when they differ. Whether nixpkgs provides the WebKit build for Apple silicon is not verified here; it is the first thing spike S1 does. If it does not, the fallback is Playwright's own download into a cache directory, which needs the network and John's word.

## 13. The work, phase by phase

Every phase from W2 ends with one row that John runs on his own phone against staging (Call, D12), with the build session's development gateway up. A row is a few minutes; what he finds wrong is fixed in the next phase, not saved for the parity pass.

| Phase | Delivers | Proved by | John's row, on staging | Depends on |
|---|---|---|---|---|
| W0 | The two requests for the staging name (12.3); the spikes below, each a throwaway page; a note of each result in the plan | each spike's own check | S3 and S5 | S1, S2, S4: nothing. S3, S5: section 15's acts 1 to 5 |
| W1 | The gateway's web foundation: 5.6 rows 1 to 12, 15 and 17; the pairing page as a minimal static bundle | pytest; a Playwright test that pairs a browser and reads one sync, in both engines | none | S1, S2 |
| W2 | `core/` for the stream and the item; the stream, the item screens, answering, the strip, the outbox; 7.8's outbox and presence rules | Vitest with the vectors; Playwright: the rows of "Task 40's steps" 1 and 2 and of phase 2A's dialog run that concern items; the two-page tests of the outbox and presence | he pairs the phone's Safari with staging, sees the fixture stream live, answers the fixture's menu by a tap and undoes one | W1; staging up |
| W3 | Chat, with the handover | 7.7's tests; the rest of phase 2A's run; the handover's run | he sends a message in the fixture chat by the on-screen keyboard and by dictation; the composer stays above the keyboard and the list keeps its end | W2 |
| W4 | The dashboard, session and steward detail, topics, the pane and its lock, the inspector | phase 2B's dashboard run (17 rows); the two-page test of the pane | he opens the Fleet and a pane on the phone, and the three columns in the Mac's browser | W2 |
| W5 | History, Health, Settings, the router review, the key map and palette, the manifest, the service worker, updates, offline; the read by tag's use (section 8) | phase 2D's run (15 rows); the offline and update tests; the two-page test of updates; section 8's key rows | he adds staging to the Home Screen, pairs that app by a pasted link, opens it in airplane mode, and sees `Update ready` after a rebuild | W2 to W4 |
| W6 | The Home Assistant link (5.6 rows 13, 14; 10.1); web push and the carriers (row 16; 10.2, 10.3) | pytest, the carriers' cases among it; the notifier's run against the fake (`gateway/README.md`, "Phase 2C's notifier run") with the new link; the push tests of section 11 | he turns web push on in the Mac's browser and, if S3 passed, in the phone's Home Screen app: a card, its tap, its replacement | W5 for the worker; S3, S5 |
| W7 | The parity pass: the port ledger complete; every row of the native runbooks that still applies, in Playwright; the two requests for the production name and the packaging brief (12.3); an acceptance run recorded in `web/README.md` | the ledger has no open row; the run is green in four projects; section 15's staging rows have results | section 15's act 8, whole | W2 to W6 |
| The switch-over | John's, not a build phase: the production name, the packaged gateway, the pairings, Home Assistant's package (section 15, acts 9 to 17) | the switch-over's own rows, at first real use: what only production can show | | W7 |
| W8 | The archive (section 14); John's runbook; `gateway/README.md` and `homeassistant/README.md` rewritten for the web mode | the gateway's suite green with the native code gone | | the switch-over's rows have results; John's word (J20) |

**The spikes**

| # | Must show | Where | If it fails |
|---|---|---|---|
| S1 | In Playwright's WebKit and Chromium on `http://127.0.0.1:<port>`: a non-extractable P-256 key is made, stored in IndexedDB, survives a reload and a relaunch of a persistent context, and signs vector S1's base so that `verify_raw` accepts it; Web Locks and `BroadcastChannel` work between two pages. Also: nixpkgs' browsers run on hera | hera, loopback | Loopback not a secure context in one engine: use `http://localhost`. A `CryptoKey` not storable: J19 as decided cannot stand; stop for John. No Web Locks in an engine: 7.8's four rules fall to the channel alone there, and the plan says so |
| S2 | The stream read by a signed `fetch`: frames arrive one by one within a second; an abort ends it; a body idle for 45 s is seen. Then the same through the staging name | hera, loopback; then staging | Frames batched: a hop's buffering or gzip rule is wrong; fix section 4's rows before W2. No streaming body in an engine: fall back to a sync every 5 s there, and say so to John |
| S3 | On John's iPhone, under the private CA: a service worker registers on the staging page in Safari and in a Home Screen app; a push subscription is granted in the Home Screen app; a pushed card shows and its tap opens the app; a replacement under the same tag replaces | staging, John's phone | No worker on iOS: the phone has no offline shell and no install benefit; the tab still works. No push on iOS: web push is the Mac's only, which is the intended use (D8); 10.2 loses its iOS sentence |
| S4 | The policy of 6.1 with the pinned Preact's production bundle: the page mounts in both engines with no violation; an `innerHTML` assignment throws in Chromium; the worker registers through the `inbox` policy | hera, loopback | An engine refuses the `trusted-types` directive itself: drop that directive for that engine by its own behaviour, never the requirement |
| S5 | On John's iPhone: a Home Assistant notification whose `url` is a staging page opens in Safari proper, where a paired key lives; the same for an Open button's `uri`; on the Watch, what Open does. John sends that one notification by hand, from Home Assistant's own service call; the package is not touched | staging, John's phone and Watch | It opens in a view with storage of its own: set the companion app to open links in Safari; if no setting does it, the phone's tap lands on the unpaired screen and question 3 of section 16 reopens |

S4 and S5 are additions to D9's three (Drafter, E21).

## 14. The native app's archive (J20)

In W8, after the switch-over's rows have results and John's word, in this order:

1. Tag the last commit of main that holds the native code `native-final`, and make the branch `archive/native` at it. Nothing is deleted from history.
2. Remove from main: `app/` whole; `tools/agent_inbox_refresh.py`, its tests and `tools/com.newartisans.agent-inbox.refresh.plist`; the refresh half of `tools/README.md` (its lines 1 to 180).
3. Remove from the gateway: `gw/tlsid.py` and the `addresses` mode (`Listeners`' two sites, `_listeners_of`, `listener_of`, the keys `lan`, `wg` and `listen`, which then has one value); `gw/api/builds.py` and the build and refresh halves of `gw/builds.py`, the results reader (`gw/server.py:632-650`), `approve-build`, the key `app_repo`; `gw/api/roster.py`'s three calls, the `roster` key type in `ROUTE_KEYS`, `approve_device`, the rekey (`pair --rekey`, the rekey rows of `pair_codes`); the platforms `ios`, `ipados`, `macos`, `simulator`, the storages `secure-enclave` and `software`, the three native guards, `software_key_refused`, `simulator_refused`; comparison code v1 and the pin; the `agentinbox` link.
4. Retire in the contracts: C0.1's two listeners, CC-1's listener rule and CC-2; C3.5's builds half and the refresh; C3.6's approve, revoke and breaker reset; C4.4's `roster` row; C4.6's native rows; C6.1's link, C6.4; C9 whole; C10.1's `builds[]`; C10.2's build segments; C11's lines for all of these; the notices `refresh-failed` and `build-unapproved` (C0.5); vector P1. The contracts keep a short list of what was retired and where the archive is.
5. The design of 2026-11-07 is not rewritten. It gains a note at its head: its sections 3.3, 11, 13.1, 13.3 and 14.3 to 14.6 are superseded by this document, and the rest stands.

The fixture samples and the port ledger were taken in W2 and W7, so nothing the web client's tests read is under `app/` by then.

## 15. John's own acts, in order

*Note of 2026-11-27, at the close of the parity pass (W7). Acts 2 to 4 and 9 to 14 below name Vulcan: its certificates, its vhosts, the route on hera behind them and the name `inbox.vulcan.lan`. They are superseded by John's decision of 2026-11-18 (the note at this document's head). The acts as they now stand are sections B to D of the first-use runbook, `docs/first-use-runbook.md`, and `web/README.md`'s "John's rows". The text below is left as it was written.*

**For staging, at W0**
- [ ] 1. Answer section 16's questions, or let the recommendations stand.
- [ ] 2. Issue the staging certificate on Vulcan, `renew-certificate.sh "inbox-dev.vulcan.lan" -o /var/lib/nginx-certs -d 365 --owner nginx:nginx`, and add the name to `DOMAINS` in `renew-nginx-certs.sh` (A.5).
- [ ] 3. Add its DNS record in Technitium, unless a wildcard already answers (A.5).
- [ ] 4. Give his word for the staging vhost on Vulcan and the staging route on hera (12.3), and switch each.
- [ ] 5. Check that each device trusts the root: the phone already does for `hass.vulcan.lan`; a Mac's browser needs the root trusted in the keychain (`nixos/certs/CERTIFICATES.md:396-399`).
- [ ] 6. Run spikes S3 and S5 on the iPhone and the Watch, against staging. For S5 he sends one notification by hand from Home Assistant, its `url` a staging page; nothing of the package changes.

**During the work, on staging**
- [ ] 7. One row at the end of each of W2 to W6 (section 13's column). Pairing on staging takes no factor: the build session runs `agent-inbox --env dev pair`, and John reads the page's code back to it.
- [ ] 8. W7's device rows, all on staging: the iPhone on Wi-Fi, and on the tunnel with Wi-Fi off (the name resolves, the page loads, the stream is live, an answer is recorded on the fixture fleet); the Home Screen app, paired, opening offline; storage reading persistent there; the cover in the app switcher; web push on the Mac and, if S3 passed, on the phone (a card, its tap, its replacement); and, noted when it is known, whether a tab left unused for a week is still paired.

**The switch-over, after W7**
- [ ] 9. Issue the production certificate, `inbox.vulcan.lan`, add it to `DOMAINS`, and add its DNS record.
- [ ] 10. Give his word for the production vhost and route (12.3), and switch each.
- [ ] 11. The packaged gateway on hera (his J9), with `listen`, `origin`, `web_root`, `forwarders` and `push_contact` in `gateway.toml`; the tag key's keychain item as today; the VAPID key made with `agent-inbox vapid new` and stored as `agent-inbox-vapid-key`; the first start at hera's screen; the router copy approved (the existing act).
- [ ] 12. Pair each browser at the terminal, with the factor: the Mac's browser; the phone's Safari; the phone's Home Screen app; the iPad's; the Mac's Dock app if he uses Safari's.
- [ ] 13. Install: Add to Home Screen; Add to Dock. Use a browser profile with no extension that reads all sites.
- [ ] 14. Home Assistant: paste the package again, whose `link_re` holds the production name; change the two address secrets; see that its host trusts the Vulcan root; set the companion app to open links in Safari; write `ha_host`, and `ha_iphone` as the phone's Safari pairing; restart the gateway.
- [ ] 15. Turn web push on in the Mac's Settings, and send the test.
- [ ] 16. The switch-over's own rows, at first real use, which only production can show: the real package's card on the phone and its tap; the Watch's buttons; a real session's question answered and recorded; the production name reached on the tunnel.
- [ ] 17. His word that the web app is in use (J17); then for the archive and its tag (J20); then the push to GitHub, private (J18).

## 16. Decided on John's behalf, and what is left to him

### 16.1 The coordinator's calls

D1 to D11 stand as written in `web-app-decisions.md` (at the tag `native-final`, in `docs/superpowers/research/2026-11-16-web/`), his to reverse: D1 one origin; D2 the path through Vulcan to a loopback gateway; D3 sign-in in detail; D4 nothing agent-written is markup, and the headers, as amended to `https` links only (P3); D5 the stack; D6 the client's shape; D7 an installable app; D8 both notification paths; D9 scope and order; D10 the non-goals; D11 his own acts.

D12 to D17 answer the builder's six questions (`builder-check.md`, beside it), and are his to reverse as the others are:

| # | Call | Where |
|---|---|---|
| D12 | A staging origin, `inbox-dev.vulcan.lan`, fronts the development gateway from W0. The two nginx requests are written in W0 for staging and in W7 for production, and the packaging brief in W7. The spikes and every device row before the switch-over run on staging; what only production can show is the switch-over's own rows | 4, 12.3, 13, 15 |
| D13 | One policy decides; each carrier delivers and keeps its own state; neither's outage touches the other; push alone is a whole configuration | 10.3 |
| D14 | A signed read by tag, `GET /v1/items?tag=` | 5.6 row 17, 8 |
| D15 | Several tabs are a supported daily mode, with exactly four coordinations | 7.8, 11 |
| D16 | The sources are committed beside the design (they are kept at the tag `native-final`), and what the two requests must follow is Appendix A | the head, Appendix A |
| D17 | `history.state` holds identifiers only, never text | 8, P9 |

Also the coordinator's, from the first round: the breaker is reset at the terminal alone (16.3, item 1).

### 16.2 The drafter's calls

| # | Call | Closes |
|---|---|---|
| E1 | `listen` chooses the mode; one development gateway serves one mode | D2's "stays direct": the development listener is TLS today (`gw/api/app.py:193`) |
| E2 | No Vite server in the path: the gateway serves `web/dist`, rebuilt on change | development under the real origin and policy |
| E3 | A web device has no roster key; comparison code v2 over the code, the key and the origin | the code's inputs (`gw/pairing.py:97-101`) name a roster key and a pin that a browser lacks |
| E4 | A pairing that replaces a key wipes the page's stores | no pin tells a rebuilt gateway from the same one |
| E5 | The gateway sends `X-Accel-Buffering: no` on the stream | a proxy's buffering default must not decide liveness |
| E6 | No access log on either hop | paths and search words would be logged where the gateway logs none |
| E7 | Vulcan's vhost refuses `/v1/ha/` to all but Home Assistant's address | any LAN device could otherwise trip the breaker |
| E8 | `pair` offers to revoke an active web device of the same name | a lost key leaves a dead entry |
| E9 | The audit chain check, the answer journal and a roster-change alarm are ported | D6 does not list them; J17 asks parity; the journal is what exposes a copied key |
| E10 | The breaker is reset at the terminal, under the factor | the reset took a roster signature, which no web device has, and the CLI has no command (question 1) |
| E11 | `trusted-types inbox` in the policy, one policy with one function | registering the worker is a guarded sink; without the directive any policy could be made |
| E12 | `Strict-Transport-Security` on an `https` origin | TLS stripping on the LAN |
| E13 | `fake-indexeddb` as a development dependency | the storage modules' unit tests |
| E14 | The inline Markdown subset, with a new table of vectors | natively Apple's parser did it; there is nothing to port |
| E15 | A chat whose messages are not listed takes no send | an offline reply would name no message |
| E16 | Paths hold only a root or a tag; titles hold no agent text | browser history is synced and logged |
| E17 | `Double the hold` as a setting | a page cannot detect a screen reader |
| E18 | The icons are drawn once and committed | the script leaves main with `app/` |
| E19 | Home Assistant's two calls come through `inbox.vulcan.lan`; H2 reads the forwarded address | D2's loopback listener leaves the LAN-only intake (`gw/api/app.py:351`) with no listener |
| E20 | `ha_iphone` names the phone's Safari pairing | a card's tap opens the browser |
| E21 | Spikes S4 (the policy with the real bundle) and S5 (the companion app's link) | each can sink a decision |
| E22 | Web devices' build report is the bundle id, 64 hex; the page learns of an update from `health.web.bundle` | D3's "hash of the bundle" does not fit `build`'s form (`gw/pairing.py:369-382`) |
| E23 | The pairing body names its origin; the development gateway accepts its loopback address beside `origin` | D12 has one development gateway reached by two origins, and the comparison code covers the origin |
| E24 | `notified.result` gains `pushed`, written by a push acceptance only where the tag has no row | D13 rules "the first acceptance by any carrier", but the `notifications` row is also Home Assistant's own state, which six functions read |
| E25 | The day's count stays Home Assistant's while it is a carrier; push alone counts each decision once, by a decision number. A push device delivers by the sender's own retry and outage rules | D13 asks that Home Assistant alone keep today's meaning; the count is the relay's limit |
| E26 | The forwarded address is read from the header's end, against a new key `forwarders`; hera's module is asked for a route that admits Vulcan alone and writes no access log | the first draft had hera pass the header through; its module appends its peer, shares one allow-list among routes and logs each (`nix/config/launchd.nix:221-234`) |
| E27 | The read by tag returns the snapshot form, never a Positron item's words | C1.6 names the six calls that return them |
| E28 | The build has no lazily loaded part | a tab that does not reload at an update must need nothing more of its bundle |

### 16.3 Questions and objections

Only what changes what is built and what the sources do not settle.

1. **Who may reset a tripped breaker?** Today an enrolled device does, with Face ID, "so a Face ID reset needs no trip to a keyboard" (design 13.9). A browser key proves no fresh presence. Options: (a) the terminal with the factor only (E10); (b) any paired browser, with its one key, after a confirmation; (c) later, a WebAuthn check with user verification, which needs new verification code on the gateway. **Built as (a), by the coordinator's call, John's to reverse.** A breaker that the key which tripped it can clear guards nothing; with E7 in place, the remaining causes are John's own heavy use or a real fault. The cost is that away from home a tripped breaker stops answers until he reaches hera.
2. **`http` links: settled.** The drafter objected that D4 allowed `http` where the native app made only `https` links tappable. The coordinator amended D4: `https` only (P3), for parity and because an agent-written `http` link is the one case that sends John's browser to a page in the clear.
3. **Which client is the phone's daily one?** A Home Assistant card opens the browser, never the Home Screen app (D8). Web push opens the Home Screen app, and only it can have web push on iOS. Options: (a) Safari is the phone's client, Home Assistant its only carrier, and the Home Screen app is optional (E20); (b) the Home Screen app is the client, web push its carrier, and Home Assistant serves the Watch and the buttons, its taps landing in Safari, which must then be paired too; (c) both paired and both carriers on, the phone ringing twice. **Recommended: (a)**, which is D8's intended use. S3 and S5 may change the answer.
4. **`push_contact`.** Apple, Google and Mozilla see this address in every push. Options: a `mailto` of an address John keeps for such use, or an `https` address. An address is his private detail; none is written here. Push stays off until he sets it.
5. **Objection, for the record, to D2's second consequence**: 6.3 states what the device signature does not cover. No option is offered: it follows from J14, and the alternative, a gateway reached with no proxy under its own certificate, is what the web app leaves behind. John should read 6.3's fourth row before the switch-over.

**Still to verify, and where**: every "(browser fact)" above, in spikes S1 to S5; whether nixpkgs has Playwright's WebKit for hera (12.4); whether Home Assistant's host trusts the Vulcan root for `rest_command` (act 14); whether the tunnel's DNS answers the names (acts 8 and 16).

## Appendix A. How `*.vulcan.lan` names are served: what the two requests follow

Taken on 2026-11-16 from a read-only survey of the two repositories that own this, at the heads it read: Vulcan's NixOS configuration (`nixos/`, a clone at bcaac726) and the Macs' nix-config (`nix/`). The live systems were not read. No address of any machine is given here; the two sessions that receive the requests hold them.

### A.1 An ordinary vhost

Native nginx on Vulcan, one `services.nginx.virtualHosts."<name>.${hostPolicy.dnsName}"` block for each service, in that service's own module; `hostPolicy.dnsName` is `vulcan.lan` (`nixos/flake.nix:256-257`). Global settings are in `nixos/modules/services/web.nix:20-60`: the recommended gzip, proxy, TLS and optimisation settings, `worker_shutdown_timeout 300s`, and the `$connection_upgrade` map; port 80 redirects to HTTPS. A default server rejects the TLS handshake for any unmatched name (`nixos/modules/services/nginx-default-vhost.nix:13-17`). No vhost has a shared authentication layer: each application is its own gate. `nixos/modules/services/dns.nix:95-103`:

```nix
services.nginx.virtualHosts."dns.${hostPolicy.dnsName}" = {
  forceSSL = true;
  sslCertificate = "/var/lib/nginx-certs/dns.${hostPolicy.dnsName}.crt";
  sslCertificateKey = "/var/lib/nginx-certs/dns.${hostPolicy.dnsName}.key";
  locations."/" = {
    proxyPass = "http://127.0.0.1:5380/";
    proxyWebsockets = true;
  };
};
```

### A.2 Long-lived connections

`nixos/modules/services/stock-trader.nix:278-306`, shown without its upstream-retry lines; a `proxyPass` with no trailing slash preserves the URI. A pure event-stream variant is `nixos/modules/services/hermes-microvm.nix:122-166`: `proxy_buffering off; proxy_cache off;`, 3600 s timeouts, `proxy_set_header Connection "";`. The repository sets no `proxyTimeout`, so without these the module's default applies, and every streaming vhost overrides it.

```nix
locations."/" = {
  proxyPass = "http://stock-trader";       # no trailing slash: URI preserved
  proxyWebsockets = true;
  extraConfig = ''
    proxy_connect_timeout 3600;
    proxy_send_timeout 3600;
    proxy_read_timeout 3600;
    proxy_buffering off;
    proxy_request_buffering off;
  '';
};
```

### A.3 A proxy to another machine

No `*.vulcan.lan` vhost fronts a service on another machine today; the inbox's is the first. The one off-host proxy is the loopback vhost `hera-llm-proxy`, `nixos/modules/services/hera-llm-proxy.nix:93-153`, shown here without its secret include. The recommended proxy settings send `Host $host` and the `X-Forwarded-*` headers, so they are turned off where the upstream has a TLS name of its own (`:106-112`).

```nix
upstreamHost = hostRegistry.hosts.hera.dnsName;          # hera.lan
locations."/" = {
  proxyPass = upstreamUrl;                               # https://hera.lan
  recommendedProxySettings = false;   # else Host: becomes the client-facing name
  extraConfig = ''
    proxy_ssl_verify on;
    proxy_ssl_verify_depth 3;
    proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
    proxy_ssl_name ${upstreamHost};
    proxy_ssl_server_name on;
    proxy_buffering off;  proxy_cache off;
    proxy_connect_timeout 30s; proxy_send_timeout 3600s; proxy_read_timeout 3600s;
    proxy_http_version 1.1; proxy_set_header Connection "";
    proxy_set_header Host ${upstreamHost};
  '';
};
```

### A.4 hera's route module

hera's root nginx is a LaunchDaemon made by the module `johnw.omlxProxy`: its options in `nix/config/omlx-proxy-boundary.nix:93-140`, its nginx text in `nix/config/launchd.nix`, hera's values in `nix/config/darwin.nix:138-155` and `:266-279`.

| Option | Holds |
|---|---|
| `enable`, `legacyGatewayEnable` | the gateway itself |
| `listenAddresses` | the interface addresses it binds; on hera, the LAN's and the direct link's |
| `allowedSources` | the peers admitted, each a single address; on hera, Vulcan's among several |
| `certificateFile`, `certificateKeyFile`, `trustedCaFile` | hera's certificate for `hera.lan`, issued by the Vulcan intermediate, its host-local key, and the root. The certificate was issued by hand and is in no renewal list; it ends on 2027-08-21 |
| `routes` | a list of `{ path; port; rewritePaths; origin; }` (`omlx-proxy-boundary.nix:53-83`): `path` a public prefix, `port` the loopback HTTP port behind it, `rewritePaths` the response paths rewritten under the prefix, `origin` a gateway port that serves the upstream unmodified at the root of an origin of its own, the prefix then only redirecting there. hera declares no route today |

A route with `origin` set gets a server of its own on each listen address at that port (`routedOriginServer`, `launchd.nix:206-249`): the main server's TLS lines, the whole list of allowed sources and `deny all` (`:223-224`), an access log (`:221`), and one location that proxies to the loopback port with no URI part, `proxy_http_version 1.1`, `proxy_buffering off`, `X-Real-IP $remote_addr`, `X-Forwarded-For $proxy_add_x_forwarded_for` (`:234`), the upgrade headers, and the module's own timeouts. Such a route must have no `rewritePaths`, and its ports must be distinct. That is the shape the inbox needs, since a path prefix rewrites the path that the signature covers:

```nix
routes = [
  { path = "/inbox-dev"; port = 7444;   origin = <P_route_dev>; }   # W0
  { path = "/inbox";     port = <P_gw>; origin = <P_route>; }       # W7
];
```

### A.5 Certificates, DNS and the rest of a new name

- **The CA** is step-ca on Vulcan, loopback only (`nixos/modules/services/certificates.nix:25-79`). Issuance is neither ACME nor a wildcard: each vhost has its own certificate at `/var/lib/nginx-certs/<name>.vulcan.lan.{crt,key}`.
- **Issuing** is John's act, never an assistant's (`nix/config/ai/skills/install-service/SKILL.md:15-17`): `sudo /etc/nixos/certs/renew-certificate.sh "<name>.vulcan.lan" -o /var/lib/nginx-certs -d 365 --owner nginx:nginx` (`nixos/CLAUDE.md:314-315`). It makes RSA 2048 with the name as its one SAN, for 365 days.
- **Renewal**: the `nginx-cert-renewal` timer runs monthly and reissues every name in the `DOMAINS` array of `nixos/certs/renew-nginx-certs.sh` (`:49-94`), then reloads nginx. A new name is added to that array.
- **A helper**: `common.nginxSSLPaths "<name>"` gives the two certificate paths (`nixos/modules/lib/common.nix:50-53`); most modules write them out.
- **DNS**: Technitium on Vulcan. Records are not in the repository; a new name is added by hand in its console, unless a wildcard already answers, which the files do not settle.
- **With a new vhost**: its module is imported in `nixos/hosts/vulcan/application-modules.nix`; a blackbox HTTPS target (`nixos/modules/services/blackbox-monitoring.nix:834` onward); a line in `docs/ports.txt`.
- **Trust in browsers** is by hand on each device: `nixos/certs/CERTIFICATES.md:396-399` for a Mac, `:419-426` for iOS, with the Certificate Trust Settings switch. The phone already uses `hass.vulcan.lan` this way.
- **The tunnel** ends on the router, and its DNS setting is in neither repository; tunnel traffic reaches Vulcan's LAN address through the router. That the staging name resolves on the tunnel is one of John's rows.
- **Home Assistant** is served at `hass.vulcan.lan` from Vulcan itself (`nixos/modules/services/home-assistant.nix:1390-1416`).

### A.6 A TypeScript front end built in nix

`nixos/pkgs/stock-trader-frontend.nix:14-36`, a Vite single-page app whose `npm run build` runs `tsc -b && vite build`. The Python service that owns it serves the result from a directory named in its environment (`nixos/modules/services/stock-trader.nix:151`). In `nix/` the convention is the same builder, with the source and `npmDepsHash` taken from its source catalog (`nix/packages/source-catalog.nix`).

```nix
buildNpmPackage {
  pname = "stock-trader-frontend";
  inherit version src;
  sourceRoot = "${src.name or "source"}/web";
  npmDepsHash = "sha256-...";
  installPhase = ''runHook preInstall; mkdir -p $out; cp -r dist/* $out/; runHook postInstall'';
}
```
