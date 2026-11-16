# Web Gateway Foundation (phase W1 on the gateway, and W0's two requests) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** With `listen = "loopback"` in `gateway.toml` the gateway is one plain HTTP listener on hera's loopback behind the two nginx hops: it serves a built bundle of the web client with the page's security headers, pairs a browser as a device of platform `web` by a link and comparison code v2, limits by the client's forwarded address and by device, takes Home Assistant's calls on the one listener, and is reset at the terminal; and the two requests for the staging name are written first, so that they can be sent while the rest is built.

**Architecture:** Everything of the web mode stands behind the one key `listen`, and `addresses`, today's two TLS listeners, stays the default and answers byte for byte as it does now. In `loopback` mode `api.app` binds 127.0.0.1 alone with no TLS identity, registers thirteen explicit static routes from a new module `api.static` that pass unsigned by their canonical paths, sets the headers on every response through `on_response_prepare` (the stream's included), and reads each request's client address from the end of `X-Forwarded-For` by a pure function in a new module `proxy`. Pairing gains the platform `web`, whose device has one key, takes its name from the terminal's `--name` kept with the code, and whose comparison code covers the page's origin. No table is added: schema version 10 is one column.

**Tech Stack:** Python 3.14, aiohttp 3.14, SQLite (the gateway's store, schema version 10), pytest (`filterwarnings = error`); the standard library alone for everything new. No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-16-agent-inbox-web-app-design.md` ("the design": sections 4, 5, 6.1, 6.3, 9.3, 11, 12.2, 12.3, 15, 16 and Appendix A; its section 5.6 rows 1 to 12, 15 and 17 are this plan's), with `docs/superpowers/research/2026-11-16-web/web-app-decisions.md` (J13 to J20, D1 to D17) and `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("the contracts", `Cn`), all as committed at 40bd6f2 on `work/web-gateway`. The design governs; where it and the code disagree, "Corrections to the design" below says so and the plan follows the code.

**Branch and worktree:** `work/web-gateway` in `/Users/johnw/Products/agent-inbox-web-gw`. Every command starts with `cd /Users/johnw/Products/agent-inbox-web-gw/gateway`, and every path below is relative to that `gateway/` unless it begins `docs/` or `/`. The venv is `gateway/.venv`, a link that is there; nothing is installed. Line numbers are those of 40bd6f2; where a named function has moved, the implementer follows the code and says so in his result.

## Corrections to the design

Each was found by reading the code the design cites. The plan is built on the right-hand reading.

1. **The headers cannot be a middleware** (5.6 row 5, "new outermost middleware `_headers`"). The stream's handler prepares its response itself (`agent_inbox/api/reads.py:104-105`), before any middleware sees it, so a middleware cannot set a header on the stream. The plan sets them in `app.on_response_prepare`, which aiohttp runs for every response the app prepares, a refusal's and the stream's included. One residue is stated in C0.7: a request that is not HTTP at all is answered by aiohttp's protocol code with a bare 400 outside the app, with none of the headers; behind nginx such a request does not arrive.
2. **A terminal revocation does not close streams "at once"** (5.3, citing `gw/api/roster.py:58-59`). Those lines are the device's own revoke call. `agent-inbox revoke` runs in a process of its own and reaches no bus: the stream ends when it next reads the store, within `keepalive_s`, 15 s (`agent_inbox/api/reads.py`, the module's docstring). Nothing here changes that; the sentences this plan writes say "within 15 s".
3. **Schema version 10 is `pair_codes.name` alone** (5.6 row 9). The three push tables are the push plan's, which takes version 11. `devices.roster_key` stays NOT NULL and holds the empty value for a web device, as the design says.
4. **`push_contact` and `notifier.push` are not this plan's** (5.6 rows 1 and 11). `push_contact` is not added to `config.KEYS`, so a `gateway.toml` that holds it is refused as a key not listed until the push plan lists it.
5. **`ensure_tls` has three callers, not one** (5.6 row 2 names `gw/server.py:554-592`): `server.serve` through `tls_identity`, `server.build_context` (`agent_inbox/server.py:192-197`) and `cli._pair` (`agent_inbox/cli.py:225`). All three go through one new function, `server.pin_of`, which makes nothing in `loopback` mode.
6. **The fake Home Assistant posts over TLS today** (section 4 says it "posts to the gateway on loopback"): `devfleet.fakeha._post` posts to `https://<lan>:<port>` and verifies against the development `ca.pem` (`agent_inbox/devfleet/fakeha.py:219-232`), which a loopback gateway never makes. Task 13 gives it the plain loopback address in `loopback` mode.
7. **`health.builds[]` also judges each device's build** (5.6 row 10 names `build_report`, the sync's read and `check_build`): `health._builds` (`agent_inbox/health.py:474-491`) lists every active device with `approved`. A web device is left out of `builds[]`; its bundle is `health.web.bundle` and its own report is the roster's `build`.
8. **The request files' names.** 12.3 names `docs/requests/vulcan-vhost.md` and `docs/requests/hera-route.md`. The coordinator's names are used, dated and marked staging, since W7 writes production's as files of their own: `docs/requests/2026-11-16-staging-route-hera.md` and `docs/requests/2026-11-16-staging-vhost-vulcan.md`.
9. **Two citations have drifted by lines**: the intake's lookup by tag is `agent_inbox/api/ha.py:261` (the design says `:263`), and the sync's roster is `agent_inbox/api/reads.py:225` (`:228`). Nothing follows from either.

Every other file, function and line that section 5.6 rows 1 to 12, 15 and 17 cite was checked against the worktree and holds.

## Global Constraints

- **`addresses` stays the default and answers as it does.** A `gateway.toml` without `listen` is read exactly as today. In `addresses` mode no static route is registered, no header is added, no forwarded header is read and no device limit is taken; the native reference must keep working until the archive. Every existing test passes unchanged unless a task names the test and says why it changes. The named ones: `tests/test_foundation.py::test_config_takes_every_key_it_lists` (Task 2); every assertion of the schema version `"9"` in `tests/test_store.py` and `tests/test_reads.py:870` (Task 8); `tests/test_health.py::test_snapshot_shape` and `::test_the_snapshot_emits_every_key_of_c10_1_with_null_where_nothing_is_known_yet` (Task 12); the helper `at_hera` of `tests/test_pairing.py`, which gains one keyword with today's value as its default (Task 11).
- **Nothing live.** No `launchctl`; nothing under `~/.local/share/agent-inbox`, `~/.local/share/agent-inbox-dev` or `~/.local/state/agent-inbox`; no keychain; no real session; no tmux server but a test's own, with `TMUX` emptied; no network beyond 127.0.0.1. Every CLI call in a test passes `--state-dir` under its `tmp_path`. No test binds a fixed port: a port is 0 or one found free by the test.
- **No secrets** in files, tests, logs or commits, and no address of any machine of John's in a file under `docs/`. The private addresses in tests are those the suite already uses for examples (`192.168.1.20`, `10.6.0.1`) and their neighbours.
- **ASCII punctuation only and no invisible characters** in every file this plan writes or edits: no U+00A0, no zero-width or bidi characters, no typographic quotes or dashes, no tabs in Python sources. Text already in the contracts is left as it is.
- **Python as the gateway has it:** 3.14, aiohttp and `cryptography` alone, lines to 120 columns, a docstring on every function that says its rule, no new dependency.
- **TDD.** Each task writes its failing test first, sees it fail, implements, sees it pass, then commits. Tasks 1 and 17 are text: each says what stands in the red step's place.
- **Tests:** `cd /Users/johnw/Products/agent-inbox-web-gw/gateway && .venv/bin/python -m pytest -W error <files> -q`. Every task's pass step ends with the whole suite but the fixture fleet's, `.venv/bin/python -m pytest -W error -q -m 'not hera'`, which is 7526 passed at 40bd6f2 and must stay green with only this plan's tests added. The hera-marked tests are not run by implementers.
- **No wall-clock bound a loaded hera can break.** A unit test's time is the `FakeClock`'s; a test that waits uses `tests.helpers.until`. No test sleeps to let time pass. Task 16's one end-to-end test runs on the real clock and bounds each wait at 20 s or more.
- **The log in a test.** A test that reads the log begins `caplog.set_level(logging.INFO, logger="agent_inbox")` and reads `[json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]`. A negative assertion on the log is made only beside a positive one.
- **The copy rules.** Every line the gateway composes for John is a vocabulary row of `agent_inbox/vocab.py`, held to the contracts' C11 row for row by `tests/test_vocab.py::test_refusals_are_c11_1_row_for_row` and `::test_each_refusal_stands_where_c11_1_has_it`. This plan adds no refusal code and changes no row: a web refusal is `malformed`, `rate_limited` or `unknown_tag`, each with its line as it stands. It changes one vocabulary function, `pair_confirm_prompt` (Task 10), with C6.3's sentence. The terminal's new lines are given word for word in Tasks 11 and 15 and pinned by their tests; none is cheerful and none ends with an exclamation mark.
- **The contracts are amended in the task that changes the behaviour**, in their own style: the rule first, in the present tense, with the section it follows and a `CC-n` where it is a call. This plan takes CC-76 to CC-84 and section C0.7; another plan of the web app numbers from CC-85. Three rules for an implementer who edits the contracts: a heading `### n.m ` must stay unique (`tests.helpers.contract_section` asserts it); no `json` fenced block is added to C7.3 or C10.1 before the ones there, which tests read by position (C10.1's one block is amended in place); C11's tables are not touched.
- **Commits** are signed and name their paths, from the worktree's root: `git add <paths> && git commit -S -m "<subject>" -m "$TRAILERS" -- <paths>`, with `TRAILERS` the two lines `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018B4HUnhN3CDFm4REEvAPxc`, so that every message ends with them. No push, rebase, reset, stash or amend. Nothing is pushed, landed or activated: that is John's word.
- **Models and reports.** Every agent that builds or reviews this plan runs on the model the coordinator names. Implementers write no report file: their structured result is the report.
- **Not in this plan:** web push and its tables, keys and calls; the notifier's link, `link_re` and the platform rule of `ha_iphone` (5.6 rows 13, 14, 16); anything under `web/`; the packaging brief; the production requests (W7); the archive. No file of the design is edited.

## Review Focus

What a browser, or any machine of the LAN, can now reach that nothing could before, most likely first.

1. **An unsigned path that reaches a file it should not**: `..` spelt as `%2e%2e`, a `%2F` inside a name, a link that leaves the bundle, a file of a type not listed (a source map, a dotfile), a subdirectory, a catch-all added by accident. Expected: 401 `signature_missing` for a path no static route takes, 404 `not_found` for a name no listed file has, and never a byte of anything outside the bundle's listed files. Tests `test_nothing_outside_the_bundles_listed_files_is_ever_served` and `test_the_static_routes_are_exactly_the_listed_ones_and_none_is_a_catch_all` in Task 5.
2. **A forwarded header forged to evade the unsigned limit or to pass the intake's source check**: a peer that reaches hera's route without Vulcan and sends its own list; a list whose entries are no addresses; two header lines. Expected: the end of the list decides, so a forged list moves no bucket and never reads as Home Assistant's host. Tests `test_the_clients_address_is_read_from_the_headers_end` and `test_the_unsigned_limit_is_by_the_clients_address_and_a_forged_list_moves_no_bucket` in Task 4, `test_in_the_loopback_mode_h2_reads_the_clients_address_and_no_forged_list_passes` in Task 13.
3. **A `web` device's fields accepted on a native device, or the reverse, or in the wrong mode**: `webcrypto` with a roster key, a native platform with guard `none`, a web body to an `addresses` gateway, a native body to a `loopback` one, a web device signing a roster call. Expected: 400 `malformed` at the pairing, and `roster_required` or `unknown_key` at the call. Tests `test_a_web_body_that_carries_anything_of_a_native_device_or_another_origin_is_malformed`, `test_the_addresses_mode_takes_nothing_of_a_web_device`, `test_the_loopback_mode_takes_no_native_device` and `test_a_web_device_signs_no_roster_call` in Task 10.
4. **A comparison code that does not bind the origin**: a page served under another name posts the same code and key and shows the same six digits. Expected: an origin the gateway does not accept is refused, and each accepted origin gives another code. Tests `test_the_comparison_code_binds_the_origin_the_key_and_the_code` in Task 9 and `test_the_development_gateway_takes_a_pairing_by_either_of_its_origins_and_each_shows_its_own_code` in Task 10.
5. **The loopback mode leaving a TLS or a LAN listener up, or making a TLS identity**: a `lan` key left in the file, a caller of `ensure_tls` missed. Expected: one site, on 127.0.0.1, plain; no `tls/` directory; a TLS context in `loopback` mode and none in `addresses` mode are both refused. Tests `test_a_listener_is_tls_exactly_in_the_addresses_mode` and `test_serve_in_the_loopback_mode_makes_no_tls_directory_and_binds_127_0_0_1_alone` in Task 3.

## What this plan needs from the other plans, and what they may rely on

- **The client's plan may rely on exactly this.** The static routes and their cache rules (Task 5, C0.7). `build.json` is `{"bundle": <64 lowercase hex>, "files": [<path>]}`, each path as the browser asks for it, beginning with `/`: `/assets/<name>`, `/icons/<name>` or `/manifest.webmanifest`; a file's name is `[A-Za-z0-9][A-Za-z0-9._-]{0,127}` with one of the extensions `.html`, `.js`, `.css`, `.json`, `.webmanifest`, `.png`, and `assets/` and `icons/` hold no subdirectory. `scripts/stamp.mjs` must write that form: the production gateway refuses to start on any other. The pairing body of C6.2 for `web` (Task 10): `platform` `web`, `key_storage` `webcrypto`, `roster_guard` `none`, `name` and `roster_key` `null`, `origin` the page's `location.origin`, `build` `null` or `{"commit": <the bundle id>, "profile_expires_at": null}`. The sync's `build=<the bundle id>` with no `profile_expires` (Task 10). Comparison code v2 and vector P2 (Task 9). `health.web` and `health.proxy` (Task 12). `GET /v1/items?tag=` (Task 14). The limits: 600 signed requests a minute a device, bursts of 120.
- **The push plan** takes schema version 11, the key `push_contact`, `health.notifier.push`, section C7.10 and CC numbers from CC-85. It may rely on `Config.origin`, `Config.listen` and `tests.helpers.as_loopback`.
- **The notifier's plan** (5.6 rows 13 and 14) may rely on `Config.origin` as where sent links point. Until it lands, `Notifier.on` still asks for platform `ios`, so no loopback gateway has its notifier on outside a test.
- **This plan needs nothing of them.** Its tests make their own bundle (`tests.helpers.web_bundle`) and never read `web/`.

## Conventions

- **The helpers and test bodies below were written from reading and never run**, but for the vector values of Task 9, which were computed with the gateway's interpreter. Where a body does not meet the code as it stands, the implementer follows the code, keeps the assertion's meaning and its exact values, and names each such place in his result; that is no finding against the task.
- **Existing fixtures are used as they are**: `make_ctx`, `enrol`, `client_for`, `signed`, `sign_headers`, `run`, `until`, `point_of`, `b64url`, `ha_ctx`, `open_ids`, `contract_section` of `tests/helpers.py`; `tests/test_pairing.py`'s `setup`, `body`, `SIG`, `ROSTER`, `PIN`, `T0`, `FakeFactor`, `qrencode_on_path`, `at_hera`; `tests/test_server.py`'s `serving_ctx`, `logged` and its autouse `pristine_logging`; `tests/test_ha_intake.py`'s `intake`, `tap`, `code_of`, `HA_SECRET`; `tests/test_fakeha.py`'s `dev` and `Gateway`; `tests/test_reads.py`'s `item`, `closed`, `keep`, `get`, `refusal`, `MALFORMED`. A test module imports another as `from tests.test_x import ...`.
- **`refused(r)`**, where a new test file uses it, is `tests/test_app.py`'s: the awaited pair `(r.status, (await r.json())["error"]["code"])`.
- **A signed request before a web device can be paired** (Tasks 6 and 7) is a native device's: `ctx = make_ctx(tmp_path); d = enrol(ctx); as_loopback(ctx)`, the device enrolled first and the context turned to the web mode after, since Task 10 refuses a native pairing in `loopback` mode. A request is signed whatever the mode.
- **`created`** in a signed request of a `make_ctx` context is `int(CTX_NOW)`.

## File map

- Task 1: `docs/requests/2026-11-16-staging-route-hera.md`, `docs/requests/2026-11-16-staging-vhost-vulcan.md` (new).
- Task 2: `agent_inbox/config.py`; `tests/helpers.py` (`web_bundle`, `as_loopback`, `forwarded`); new `tests/test_web_config.py`.
- Task 3: `agent_inbox/api/app.py` (the listeners), `agent_inbox/server.py`, `agent_inbox/context.py`.
- Task 4: new `agent_inbox/proxy.py`; `agent_inbox/api/app.py` (`_caps`), `agent_inbox/limits.py` (`AddressLimiter`), `agent_inbox/context.py`; new `tests/test_proxy.py`.
- Task 5: new `agent_inbox/api/static.py`; `agent_inbox/api/app.py` (`build_app`, `_authenticate`), `agent_inbox/context.py`; new `tests/test_static.py`.
- Task 6: `agent_inbox/api/app.py` (`_headers`); new `tests/test_headers.py`.
- Task 7: `agent_inbox/limits.py` (`DeviceRequests`), `agent_inbox/api/app.py` (`_authenticate`), `agent_inbox/context.py`; new `tests/test_device_requests.py`.
- Task 8: `agent_inbox/store.py`.
- Tasks 9 and 10: `agent_inbox/pairing.py`, `agent_inbox/vocab.py`, `agent_inbox/api/reads.py`, `agent_inbox/builds.py`, `agent_inbox/health.py`; new `tests/test_web_pairing.py`.
- Task 11: `agent_inbox/cli.py` (`pair`).
- Task 12: `agent_inbox/health.py` (the snapshot's two keys; `gateway_commit` and `AGENT_INBOX_COMMIT`).
- Task 13: `agent_inbox/api/app.py`, `agent_inbox/api/ha.py`, `agent_inbox/devfleet/fakeha.py`.
- Task 14: `agent_inbox/store.py`, `agent_inbox/api/reads.py`.
- Task 15: `agent_inbox/limits.py` (`Switches`), `agent_inbox/cli.py` (`breaker reset`).
- Task 16: new `tests/test_web_e2e.py`; `agent_inbox/cli.py` only if the test finds a fault.
- Task 17: `gateway/README.md`.
- The contracts, `docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md`: Tasks 2 to 7 and 9 to 15, each its own sections.

---

### Task 1: The two requests for the staging name (W0; documents only)

**Files:**
- Create: `docs/requests/2026-11-16-staging-route-hera.md`, `docs/requests/2026-11-16-staging-vhost-vulcan.md`

**Interfaces:**
- Consumes: the design's sections 4, 12.3 and 15 and its Appendix A, which the two files quote; nothing of the code.
- Produces: two documents that the coordinator sends as they stand. Each must be whole for a reader who knows nix and nginx and nothing of this project, and who cannot open this repository. The placeholder `<P_route_dev>`, the port of hera's route, is the same text in both.

Nothing here is a test of code. The red step's place is taken by Step 1's check, which fails while the files are absent.

- [ ] **Step 1: Write the check and see it fail**

```sh
cd /Users/johnw/Products/agent-inbox-web-gw
for f in docs/requests/2026-11-16-staging-route-hera.md docs/requests/2026-11-16-staging-vhost-vulcan.md; do
  test -s "$f" || { echo "missing: $f"; continue; }
  grep -nE '[0-9]{1,3}(\.[0-9]{1,3}){3}' "$f" && echo "an address in $f"
  LC_ALL=C grep -nP '[^\x00-\x7F]' "$f" && echo "non-ASCII in $f"
  grep -c '<P_route_dev>' "$f"
done
```

Expected now: `missing:` twice. Expected after Step 2: no `missing`, no `an address`, no `non-ASCII`, and a count of at least 2 for each file. "Loopback" is written as a word and never as an address.

- [ ] **Step 2: Write `docs/requests/2026-11-16-staging-route-hera.md`**, to the session that owns nix-config (the Macs' configuration). Its sections, in this order, each holding exactly these facts:

1. **What is asked.** One route of the module `johnw.omlxProxy` on hera for the staging name of the agent inbox, and two changes to that module, which it does not yet offer for a route. Nothing is switched but by John.
2. **Background.** Six lines at most: the agent inbox gateway is a service of John's on hera; its development gateway is run by hand while a build session works (`agent-inbox --env dev serve`) and listens with plain HTTP on hera's loopback, port 7444; John's browsers reach it as `https://inbox-dev.vulcan.lan`, a vhost on Vulcan (the other request) that proxies to `https://hera.lan:<P_route_dev>`, verified against the Vulcan CA with `Host: hera.lan`, as `hera-llm-proxy` does; hera's nginx proxies that port to loopback 7444. Every API request is signed over its raw path and raw query, and the page's stream is one long response.
3. **The route**, as nix, with the sentence that `<P_route_dev>` is this session's to choose (a port free on hera's listen addresses and distinct from every route's `port` and `origin`), that it has no `rewritePaths`, and that the port chosen is reported back, since the Vulcan vhost needs it:

   ```nix
   johnw.omlxProxy.routes = [
     { path = "/inbox-dev"; port = 7444; origin = <P_route_dev>; }
   ];
   ```

4. **Two changes to the module**, each with why and with the lines it concerns as Appendix A.4 gives them: (a) this route's origin server admits Vulcan's address alone and denies every other, where today every route's server takes the module's whole `allowedSources` (`nix/config/launchd.nix:105-107`, `:223-224`); (b) this route's server writes no access log, where today each writes one (`launchd.nix:221`), because a request path names item and session ids and a search's words. The option names are the session's to choose; a per-route `allowedSources` and a per-route switch for the log are suggested.
5. **What the route must preserve**, as a checklist of `- [ ]` rows: the request target byte for byte (a server on a port of its own, `proxy_pass` with no URI part, never the path prefix, which rewrites); the headers `Content-Digest`, `Signature-Input` and `Signature` and the body untouched; `proxy_buffering off` and no read or send timeout under 3600 s (the gateway writes a comment line every 15 s); `X-Forwarded-For $proxy_add_x_forwarded_for` kept as the module has it (`launchd.nix:234`), since the gateway reads the client's address from the end of that header and Vulcan's address as hera sees it must be its last entry; no `add_header` (the gateway sets every response header); plain HTTP to loopback 7444, which answers 502 whenever the development gateway is not running, as expected.
6. **What is not asked**: the production route (a later request, `{ path = "/inbox"; port = <P_gw>; origin = <P_route>; }`); a certificate (hera's certificate for `hera.lan` serves the route; Appendix A.4's note that it was issued by hand, is in no renewal list and ends on 2027-08-21 is repeated as a fact for the session); anything on Vulcan.
7. **What John must switch**: he reviews the change and switches hera himself; then he gives the coordinator the port chosen, and Vulcan's address as hera sees it goes into the development gateway's `forwarders` (no address is written in this file).
8. **How it is checked after the switch**, three rows: from Vulcan, `curl -s https://hera.lan:<P_route_dev>/v1/sync` prints a JSON refusal whose `code` is `signature_missing` while the development gateway runs, and nginx's 502 otherwise; from any other peer of hera's list the connection is refused by the route's server; the route's server wrote no access log line for either.

- [ ] **Step 3: Write `docs/requests/2026-11-16-staging-vhost-vulcan.md`**, to the session that owns Vulcan's NixOS repository. Its sections, in this order:

1. **What is asked.** A vhost `inbox-dev.vulcan.lan` on Vulcan's nginx, in a module of its own after the pattern of `hera-llm-proxy.nix`, with its place in the renewal list, the module's import, a blackbox target and the ports line. The certificate and the DNS record are John's acts.
2. **Background**, as in the other file, from Vulcan's side, with the sentence that this is the first `*.vulcan.lan` vhost that fronts a service on another machine (Appendix A.3).
3. **The vhost**, as nix, with a line of why after it for each setting that differs from an ordinary vhost:

   ```nix
   services.nginx.virtualHosts."inbox-dev.${hostPolicy.dnsName}" = {
     forceSSL = true;
     http2 = true;
     sslCertificate = "/var/lib/nginx-certs/inbox-dev.${hostPolicy.dnsName}.crt";
     sslCertificateKey = "/var/lib/nginx-certs/inbox-dev.${hostPolicy.dnsName}.key";
     extraConfig = ''
       access_log off;
     '';
     locations."/" = {
       proxyPass = "https://hera.lan:<P_route_dev>";   # no URI part: the request target passes byte for byte
       recommendedProxySettings = false;               # else Host becomes the client-facing name
       extraConfig = ''
         proxy_ssl_verify on;
         proxy_ssl_verify_depth 3;
         proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
         proxy_ssl_name hera.lan;
         proxy_ssl_server_name on;
         proxy_set_header Host hera.lan;
         proxy_set_header X-Forwarded-For $remote_addr;
         proxy_http_version 1.1;
         proxy_set_header Connection "";
         proxy_buffering off;
         proxy_cache off;
         gzip off;
         proxy_connect_timeout 30s;
         proxy_send_timeout 3600s;
         proxy_read_timeout 3600s;
       '';
     };
     locations."/v1/ha/" = {
       extraConfig = ''
         deny all;
       '';
     };
   };
   ```

   The whys: `X-Forwarded-For $remote_addr` replaces whatever the client sent, and is the one statement of who the client is that the gateway trusts; no `add_header` anywhere, since the gateway sets the page's security policy itself and a test reads it; `/v1/ha/` is refused to every address on staging, since the development fleet's fake Home Assistant calls the gateway on hera itself (the production vhost will allow Home Assistant's address alone there).
4. **With it**: the name in the `DOMAINS` array of `certs/renew-nginx-certs.sh`; the module's import in `hosts/vulcan/application-modules.nix`; a blackbox HTTPS target that watches the certificate and nginx and takes a 502 from the upstream as up, since staging answers 502 whenever the build session's gateway is not running; a line in `docs/ports.txt`.
5. **What the vhost must preserve**, as a checklist of `- [ ]` rows, the design's section 4 as it concerns Vulcan: the target byte for byte; the three signature headers and the body; the stream neither buffered nor cut; the client's address set, not appended; no access log (with the stated residue that nginx's error log still names the request line of a failed upstream call); no `add_header`; HTTP/2 to the browser.
6. **John's acts, and their order**: the certificate first, `sudo /etc/nixos/certs/renew-certificate.sh "inbox-dev.vulcan.lan" -o /var/lib/nginx-certs -d 365 --owner nginx:nginx`, which is never an assistant's to run, and which must be done before the switch, since nginx does not load a vhost whose certificate file is absent; the DNS record in Technitium, unless a wildcard already answers; his word, and the switch; that each device trusts the root, which the phone already does for `hass.vulcan.lan`.
7. **How it is checked after the switch**: `curl -sI https://inbox-dev.vulcan.lan/pair` from a machine that trusts the root shows the gateway's `Content-Security-Policy` header and no header of nginx's making beside the usual, while the development gateway runs; `curl -s https://inbox-dev.vulcan.lan/v1/sync` prints `signature_missing`; `curl -s -o /dev/null -w '%{http_code}' -X POST https://inbox-dev.vulcan.lan/v1/ha/answer` prints 403; that frames of the stream arrive one by one is spike S2's, not this request's.
8. **What is not asked**: the production vhost `inbox.vulcan.lan` (a later request); anything on hera.

- [ ] **Step 4: Run Step 1's check again**

Expected: as Step 1 says for "after Step 2". Then read each file once as its reader: every term it uses is explained in it or is nix's or nginx's own.

- [ ] **Step 5: Commit**

```bash
git add docs/requests/2026-11-16-staging-route-hera.md docs/requests/2026-11-16-staging-vhost-vulcan.md
git commit -S -m "docs: the two requests for the staging name, hera's route and Vulcan's vhost" -m "$TRAILERS" -- docs/requests/2026-11-16-staging-route-hera.md docs/requests/2026-11-16-staging-vhost-vulcan.md
```

### Task 2: `listen` and the web mode's keys (5.6 row 1)

**Files:**
- Modify: `agent_inbox/config.py` (`KEYS`, `Config`, `load_config`), `tests/helpers.py`, `tests/test_foundation.py` (one test, named below), the contracts (C0.1, new C0.7, C13)
- Test: `tests/test_web_config.py` (new)

**Interfaces:**
- Consumes: `config._setting`, `_unicast_ipv4`, `PORTS`.
- Produces, in `agent_inbox/config.py`:
  - `LISTEN_MODES = ("addresses", "loopback")`; `WEB_KEYS = ("origin", "web_root", "forwarders")`; `LOOPBACK = "127.0.0.1"`; `FORWARDERS_MOST = 4`; `DEV_WEB_ROOT = Path(__file__).resolve().parents[2] / "web" / "dist"`. `KEYS` gains `listen` and the three of `WEB_KEYS`, and not `push_contact`.
  - `loopback_origin(port: int) -> str`: `http://127.0.0.1:<port>`.
  - `Config` gains five fields, last, in this order: `listen: str`; `origin: str | None`, where printed links point, None in `addresses` mode; `origins: tuple[str, ...]`, the origins a pairing may name, `origin` first, `()` in `addresses` mode; `web_root: Path | None`; `forwarders: tuple[str, ...]`.
  - In `loopback` mode `Config.lan` and `Config.wg` are both `LOOPBACK`, whatever the file holds for them.
- Produces, in `tests/helpers.py`:
  - `WEB_ORIGIN = "https://inbox.vulcan.lan"`; `FORWARDER = "192.168.1.2"` (Vulcan's address as hera sees it, in tests); `BUNDLE_ID = "ab" * 32`; `ASSET = "app-0a1b2c3d.js"`.
  - `web_bundle(root: Path) -> Path`: makes the fixture bundle under `root`, its directories made where absent and each file written anew, and returns `root`. Its files, exactly: `index.html` (`<!doctype html><html lang="en" translate="no"><head><meta charset="utf-8"><title>Inbox</title><script type="module" src="/assets/app-0a1b2c3d.js"></script></head><body></body></html>` and a line break); `build.json` (`json.dumps({"bundle": BUNDLE_ID, "files": ["/assets/" + ASSET, "/manifest.webmanifest", "/icons/icon-192.png"]})`); `sw.js` (`// fixture worker` and a line break); `manifest.webmanifest` (`json.dumps({"name": "Agent Inbox", "short_name": "Inbox", "id": "/", "start_url": "/stream", "scope": "/", "display": "standalone"})`); `assets/app-0a1b2c3d.js` (`export {};` and a line break); `icons/icon-192.png` (the eight bytes `b"\x89PNG\r\n\x1a\n"`).
  - `as_loopback(ctx: Context, **over: object) -> Context`: turns a context to the web mode in place and returns it: `ctx.cfg` replaced with `listen="loopback"`, `lan` and `wg` `"127.0.0.1"`, `web_root=web_bundle(ctx.cfg.state_dir / "dist")`, and in production `origin=WEB_ORIGIN`, `origins=(WEB_ORIGIN,)`, `forwarders=(FORWARDER,)`, in development `origin` and `origins` the loopback origin of the context's port and `forwarders=()`; then `over` applied to the configuration; and `ctx.pin = None`.
  - `forwarded(client: str) -> dict[str, str]`: `{"X-Forwarded-For": f"{client}, {FORWARDER}"}`, the header as hera's nginx hands it on for a client that came through Vulcan.

- [ ] **Step 1: Write the failing tests**

`tests/test_web_config.py`:

```python
import pytest
from pathlib import Path

from agent_inbox import config
from agent_inbox.config import DEV_WEB_ROOT, KEYS, WEB_KEYS, load_config

NATIVE = 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n'
PROD = ('listen = "loopback"\norigin = "https://inbox.vulcan.lan"\nweb_root = "/srv/inbox-web"\n'
        'forwarders = ["192.168.1.2"]\n')


def cfg_of(tmp_path, text, env="prod"):
    (tmp_path / "gateway.toml").write_text(text)
    return load_config(env, state_dir=tmp_path)


def without(key):
    return "".join(line + "\n" for line in PROD.splitlines() if not line.startswith(key + " "))


def test_addresses_is_the_default_and_takes_none_of_the_web_keys(tmp_path):
    cfg = cfg_of(tmp_path, NATIVE)
    assert (cfg.listen, cfg.origin, cfg.origins, cfg.web_root, cfg.forwarders) == ("addresses", None, (), None, ())
    assert cfg_of(tmp_path, 'listen = "addresses"\n' + NATIVE) == cfg
    for line in ('origin = "https://inbox.vulcan.lan"', 'web_root = "/srv/w"', 'forwarders = ["192.168.1.2"]'):
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, NATIVE + line + "\n")
        assert str(refused.value) == f'gateway.toml: {line.split(" = ")[0]} stands only with listen = "loopback"'


def test_production_loopback_requires_its_three_keys_and_reads_neither_lan_nor_wg(tmp_path):
    cfg = cfg_of(tmp_path, PROD)
    assert (cfg.listen, cfg.lan, cfg.wg, cfg.port) == ("loopback", "127.0.0.1", "127.0.0.1", 7443)
    assert (cfg.origin, cfg.origins, cfg.web_root, cfg.forwarders) == (
        "https://inbox.vulcan.lan", ("https://inbox.vulcan.lan",), Path("/srv/inbox-web"), ("192.168.1.2",))
    assert cfg_of(tmp_path, PROD + 'lan = "not an address"\nwg = 7\n') == cfg          # neither required nor read
    for key in WEB_KEYS:
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, without(key))
        assert str(refused.value) == f'gateway.toml: {key} is required with listen = "loopback"'


@pytest.mark.parametrize("line", [
    'listen = "both"', "listen = 7",
    'origin = "http://inbox.vulcan.lan"', 'origin = "https://inbox.vulcan.lan/"', 'origin = "https://Inbox.vulcan.lan"',
    'origin = "https://inbox.vulcan.lan:70000"', 'origin = "https://john@inbox.vulcan.lan"',
    'origin = "https://inbox.vulcan.lan/pair"', 'origin = "https://inbox..lan"', "origin = 7",
    'web_root = "dist"', "web_root = 7",
    "forwarders = []", 'forwarders = "192.168.1.2"', 'forwarders = ["vulcan.lan"]', 'forwarders = ["0.0.0.0"]',
    'forwarders = ["192.168.1.2", "192.168.1.2"]',
    'forwarders = ["10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.4", "10.0.0.5"]'])
def test_production_loopback_refuses_a_value_out_of_its_form_by_its_keys_name(tmp_path, line):
    key = line.split(" = ")[0]
    with pytest.raises(ValueError, match=f"^gateway.toml: {key} "):
        cfg_of(tmp_path, without(key) + line + "\n")


def test_development_defaults_the_three_and_accepts_its_loopback_origin_beside_a_staging_one(tmp_path):
    dev = cfg_of(tmp_path, 'listen = "loopback"\n', "dev")
    assert (dev.port, dev.origin, dev.origins, dev.web_root, dev.forwarders) == (
        7444, "http://127.0.0.1:7444", ("http://127.0.0.1:7444",), DEV_WEB_ROOT, ())
    assert DEV_WEB_ROOT == Path(config.__file__).resolve().parents[2] / "web" / "dist"
    staged = cfg_of(tmp_path, 'listen = "loopback"\nport = 7450\norigin = "https://inbox-dev.vulcan.lan"\n'
                              'forwarders = ["192.168.1.2"]\n', "dev")
    assert (staged.origin, staged.origins, staged.forwarders) == (
        "https://inbox-dev.vulcan.lan", ("https://inbox-dev.vulcan.lan", "http://127.0.0.1:7450"), ("192.168.1.2",))
    own = cfg_of(tmp_path, 'listen = "loopback"\norigin = "http://127.0.0.1:7444"\n', "dev")
    assert own.origins == ("http://127.0.0.1:7444",)
    for origin in ("http://127.0.0.1:7445", "http://localhost:7444", "http://inbox-dev.vulcan.lan"):
        with pytest.raises(ValueError, match="^gateway.toml: origin "):
            cfg_of(tmp_path, f'listen = "loopback"\norigin = "{origin}"\n', "dev")


def test_the_web_keys_are_listed_and_push_contact_is_not():
    assert WEB_KEYS == ("origin", "web_root", "forwarders")
    assert {"listen", *WEB_KEYS} <= KEYS and "push_contact" not in KEYS
```

`tests/test_foundation.py::test_config_takes_every_key_it_lists` changes, because three listed keys now stand only in `loopback` mode and have the tests above: its file gains the line `listen = "addresses"`, and its last assertion becomes `assert keys == KEYS - set(HA_KEYS) - set(HA_OPTIONS) - set(WEB_KEYS)`.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_web_config.py tests/test_foundation.py -q`
Expected: FAIL at the import of `DEV_WEB_ROOT`.

- [ ] **Step 3: Implement in `agent_inbox/config.py`**

- The names of Produces. `load_config` reads `listen` first (`gateway.toml: listen must be "addresses" or "loopback"` for anything else, a value of another type included), then:
  - `addresses`: `lan` and `wg` as today; the first of `WEB_KEYS` present is `gateway.toml: <key> stands only with listen = "loopback"`.
  - `loopback`: `lan` and `wg` are not looked at, whatever they hold. In production each of `WEB_KEYS` absent is `gateway.toml: <key> is required with listen = "loopback"`, in `WEB_KEYS`' order. In development `origin` defaults to `loopback_origin(port)`, `web_root` to `DEV_WEB_ROOT` and `forwarders` to `()`.
- `origin`'s form: `https://`, a host of lowercase labels (`[a-z0-9]`, inner `-`, 1 to 63 characters each, dots between, 253 at most), an optional port 1 to 65535, and nothing else: no user, path, query or final slash. In development the gateway's own `loopback_origin(port)` is taken too. Anything else: `gateway.toml: origin must be of the form https://host[:port]`.
- `origins` is `(origin,)`, and in development `(origin, loopback_origin(port))` with the second left out when it is the first.
- `web_root`: text naming an absolute path once `expanduser` is applied, else `gateway.toml: web_root must be an absolute path`. Nothing is read of it here: the bundle is Task 5's.
- `forwarders`: a list of 1 to `FORWARDERS_MOST` texts in production and 0 to `FORWARDERS_MOST` in development, each a unicast IPv4 address in its canonical spelling, each once, else `gateway.toml: forwarders must be a list of 1 to 4 IPv4 addresses, each once` (`0 to 4` in development).

- [ ] **Step 4: Add the helpers of Produces to `tests/helpers.py`**, each with a docstring. They are used from Task 3 on.

- [ ] **Step 5: Amend the contracts**

- C0.1 gains a last bullet, **The listener mode** (CC-76): `listen` is `addresses`, the default, under which everything of C0.1 stands as written, or `loopback`, one plain HTTP listener on 127.0.0.1 at `port` with no TLS and no TLS identity, `lan` and `wg` neither required nor read; one gateway serves one mode; C0.7 says what the loopback mode serves and to whom.
- A new section after C0.6, headed `### 0.7 The web mode (CC-76 to CC-78)`: one opening sentence (the gateway behind Vulcan's nginx and hera's, serving the web client and the API under one origin; the design of 2026-11-16, sections 4 and 5.6), and a table **Configuration** with one row for each of `listen`, `origin`, `web_root` and `forwarders`: its form, its default in each environment, and what it is for, with the exact rules of Step 3 and the sentence that the three stand only with `listen = "loopback"`. Later tasks add their own paragraphs to this section.
- C13 gains `- **CC-76.**` in the list's style: the listener mode and its four keys.

- [ ] **Step 6: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_web_config.py tests/test_foundation.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add gateway/agent_inbox/config.py gateway/tests/helpers.py gateway/tests/test_foundation.py gateway/tests/test_web_config.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the listener mode and the web mode's keys" -m "$TRAILERS" -- <the same paths>
```

### Task 3: The loopback listener (5.6 row 2)

**Files:**
- Modify: `agent_inbox/api/app.py` (`_listeners_of`, `check_bindable`, `Listeners`, `start_listeners`, `listener_of`, the module docstring), `agent_inbox/server.py` (`serve`, `serve_context`, `build_context`, new `pin_of`), `agent_inbox/context.py` (`pin`), the contracts (C0.1's CC-1 and CC-2)
- Test: `tests/test_app.py`, `tests/test_server.py`

**Interfaces:**
- Consumes: `Config.listen`, `config.LOOPBACK`, `tests.helpers.as_loopback` (Task 2).
- Produces:
  - `api.app._listeners_of(cfg) -> dict[str, str]`: in `loopback` mode `{"loopback": "127.0.0.1"}`.
  - `api.app.start_listeners(app, cfg, ssl_ctx: ssl.SSLContext | None) -> Listeners` and `Listeners(runner, cfg, ssl_ctx: ssl.SSLContext | None)`: the signatures keep their three positions, which existing tests wrap. A context in `loopback` mode, and none in `addresses` mode, is a ValueError raised by `start_listeners` before the runner is set up.
  - `api.app.listener_of(request) -> str`: in `loopback` mode `"loopback"` for a socket whose local address is 127.0.0.1, else `"other"`.
  - `api.app.check_bindable(cfg)`: in `loopback` mode its OSError reads `hera's loopback address cannot be bound (loopback 127.0.0.1: <why>)`.
  - `server.pin_of(cfg: Config, now: float) -> str | None`: the pin of the TLS identity, made where it is missing, in `addresses` mode; None in `loopback` mode, where nothing is made or read.
  - `server.serve_context(ctx, ssl_ctx: ssl.SSLContext | None)`; `Context.pin: str | None`.
  - The log's `server.listening` and `server.listener_failed` name the listener `loopback`.

- [ ] **Step 1: Write the failing tests**

`tests/test_app.py`, beside the listeners' tests (it imports `as_loopback` from `tests.helpers`):

```python
def test_the_loopback_mode_names_one_listener_on_127_0_0_1(tmp_path, store):
    ctx = as_loopback(app_ctx(tmp_path, store))
    assert api_app._listeners_of(ctx.cfg) == {"loopback": "127.0.0.1"}


@pytest.mark.parametrize("loopback", [True, False])
def test_a_listener_is_tls_exactly_in_the_addresses_mode(tmp_path, store, loopback):      # Review Focus 5
    ctx = app_ctx(tmp_path, store)
    paths = ensure_tls(tmp_path / "tls", ("127.0.0.1", "10.6.0.1"), float(NOW))
    wrong = server_context(paths) if loopback else None       # a TLS context in loopback mode; none in addresses mode
    if loopback:
        as_loopback(ctx)
    async def go():
        with pytest.raises(ValueError):
            await start_listeners(build_app(ctx), ctx.cfg, wrong)
    run(go())


def test_a_loopback_request_names_its_listener_loopback(tmp_path, store):
    ctx = app_ctx(tmp_path, store)
    d = enrol(ctx)                              # enrolled first: Conventions
    as_loopback(ctx)
    seen = []
    async def echo(request):
        seen.append(listener_of(request))
        return json_response({})
    async def go():
        async with client_for(with_routes(ctx, ("GET", "/v1/where", echo))) as c:
            r = await signed(c, "GET", "/v1/where", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200
    run(go())
    assert seen == ["loopback"]
```

`tests/test_server.py`, beside `test_the_development_gateway_serves_from_its_own_state_until_sigterm`:

```python
def test_serve_in_the_loopback_mode_makes_no_tls_directory_and_binds_127_0_0_1_alone(tmp_path, monkeypatch):   # Focus 5
    ...
```

Its body is that test's own, with these differences and no other: `gateway.toml` is `f'listen = "loopback"\nlan = "192.168.1.20"\nconductor_dir = "{conductor}"\n'` (a `lan` left in the file is not bound); the wrapper of `server.start_listeners` asserts `ssl_ctx is None`; the probe reads `http://127.0.0.1:{port}/v1/sync` with no `ssl` argument and still expects `(401, "signature_missing")`; and its last assertions are:

```python
    assert served == [("server.recovered", None), ("server.listening", "loopback"), ("server.started", None),
                      ("server.stopped", None)]
    assert sorted(path.name for path in tmp_path.iterdir() if path.name in ("tls", "tag.key", "inbox.sqlite3")) == [
        "inbox.sqlite3", "tag.key"]
    assert bound and all(address == ("127.0.0.1", 0) for address in bound), bound
    assert len(runners[0].addresses) == 1


def test_build_context_in_the_loopback_mode_has_no_pin_and_makes_no_tls_identity(tmp_path):
    (tmp_path / "gateway.toml").write_text(f'listen = "loopback"\nconductor_dir = "{tmp_path / "conductor"}"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    ctx = server.build_context(cfg)
    try:
        assert ctx.pin is None and server.pin_of(cfg, T0) is None and not (tmp_path / "tls").exists()
    finally:
        ctx.db.close()


def test_the_addresses_modes_pin_is_its_leafs(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "10.6.0.1"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    assert server.pin_of(cfg, T0) == leaf_pin(ensure_tls(cfg.tls_dir, (cfg.lan, cfg.wg), T0))
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_app.py tests/test_server.py -q -k "loopback or pin or tls_exactly"`
Expected: FAIL: `_listeners_of` returns `lan` and `wg`, `server.pin_of` does not exist.

- [ ] **Step 3: Implement**

- `api/app.py`: the names of Produces. `Listeners.retry` passes `ssl_context=self._ssl`, which is None in `loopback` mode; nothing else of it changes, the retry of a port that is held included. The module docstring's first paragraph says "its listeners" and names the two modes.
- `server.py`: `pin_of`. `build_context` is as it is, line for line, in `addresses` mode, the identity made once a start; in `loopback` mode it makes the state directory where `tls` is None, makes no identity whatever `tls` is, and its context's pin is None. `serve` calls `tls_identity` only in `addresses` mode and passes `serve_context` the server context or None. `tls_identity`, `ensure_tls` and `tlsid` are not changed.

- [ ] **Step 4: Amend the contracts**

- CC-1 gains: in `loopback` mode the one listener is 127.0.0.1 at `port`, 7443 and 7444 by default as before, plain HTTP; TLS ends at Vulcan's nginx and again at hera's (C0.7).
- CC-2 gains: in `loopback` mode no TLS identity is made, there is no pin, and a browser verifies the name against John's root; the bullets on the app's pin and on Home Assistant's trust of `ca.pem` are the `addresses` mode's.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_app.py tests/test_server.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, every existing listener test unchanged.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/api/app.py gateway/agent_inbox/server.py gateway/agent_inbox/context.py gateway/tests/test_app.py gateway/tests/test_server.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the loopback listener, plain HTTP on 127.0.0.1 with no TLS identity" -m "$TRAILERS" -- <the same paths>
```

### Task 4: The client's address, and the unsigned limit by it (5.6 row 6; E26)

**Files:**
- Create: `agent_inbox/proxy.py`
- Modify: `agent_inbox/api/app.py` (`_caps`, new `client_of`), `agent_inbox/limits.py` (`TokenBucket`, `AddressLimiter`), `agent_inbox/context.py`, the contracts (C0.7, C3.1's caps, C13)
- Test: `tests/test_proxy.py` (new), `tests/test_limits.py`

**Interfaces:**
- Consumes: `Config.listen`, `Config.forwarders`, `Config.env`; `as_loopback`, `FORWARDER`, `forwarded` (Task 2).
- Produces:
  - `proxy.FORWARDED = "X-Forwarded-For"`.
  - `proxy.client_address(peer: str, lines: Sequence[str], forwarders: tuple[str, ...]) -> tuple[str, bool]`: the client's address and whether the request carried a forwarded address. A pure function, by these rules in order: (1) a `peer` that is no address of 127.0.0.0/8 is the client, and the header is not read: `(peer, False)`; (2) with no header line: `(peer, False)`; (3) the lines are one list, joined in the order received and split at commas, each entry stripped of spaces and tabs; (4) where the last entry is an address of `forwarders` and another entry stands before it, the client is that entry before it, else the client is the last entry; (5) the entry chosen, and in rule 4 the last entry, are read with `ipaddress.ip_address`, IPv4 or IPv6, and the client is the chosen one's canonical text: `(text, True)`; an entry that is no address makes it `(peer, True)`.
  - `api.app.CLIENT = web.RequestKey("client", str)`; `api.app.client_of(request: web.Request) -> str`: the client's address as the caps read it for this request; in `addresses` mode `request.remote or ""`, as today.
  - `Context.unforwarded: bool = False`: true once a production gateway in `loopback` mode took a request with no forwarded address; logged once, as `proxy.no_forwarded_address` with no field, when it turns.
  - `limits.BUCKETS_MOST = 1024`; `TokenBucket.full(now: float) -> bool`, whether the bucket holds its whole burst at `now`, spending none; `AddressLimiter.take` drops every bucket that is full, when an address with no bucket arrives while there are `BUCKETS_MOST` or more. A full bucket and no bucket limit alike, so no address gains by it.

- [ ] **Step 1: Write the failing tests**

`tests/test_proxy.py`:

```python
import json
import logging

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.limits import AddressLimiter
from agent_inbox.logrule import log_event
from agent_inbox.proxy import FORWARDED, client_address
from tests.helpers import FORWARDER, as_loopback, client_for, forwarded, make_ctx, run

V = FORWARDER


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


@pytest.mark.parametrize("peer,lines,expected", [
    ("127.0.0.1", [f"192.168.1.50, {V}"], ("192.168.1.50", True)),             # through both hops
    ("127.0.0.1", [f"192.168.1.50,{V}"], ("192.168.1.50", True)),
    ("127.0.0.1", ["192.168.1.77"], ("192.168.1.77", True)),                   # a peer of hera's route, without Vulcan
    ("127.0.0.1", [f"192.168.1.9, {V}, 192.168.1.77"], ("192.168.1.77", True)),   # its forged list: the end decides
    ("127.0.0.1", [V], (V, True)),                                             # Vulcan's own, none before it
    ("127.0.0.1", [f"{V}, {V}"], (V, True)),                                   # Home Assistant, which runs on Vulcan
    ("127.0.0.1", ["10.9.9.9", f"192.168.1.50, {V}"], ("192.168.1.50", True)),    # two lines are one list
    ("127.0.0.1", [f"2001:DB8::1, {V}"], ("2001:db8::1", True)),               # the canonical text
    ("127.0.0.1", [], ("127.0.0.1", False)),
    ("127.0.0.1", [f"not-an-address, {V}"], ("127.0.0.1", True)),
    ("127.0.0.1", ["192.168.1.50, "], ("127.0.0.1", True)),
    ("127.0.0.1", [""], ("127.0.0.1", True)),
    ("127.0.0.1", [f"192.168.1.50, {V}x"], ("127.0.0.1", True)),
    ("192.168.1.9", ["10.0.0.1"], ("192.168.1.9", False)),                     # no loopback peer: header not read
])
def test_the_clients_address_is_read_from_the_headers_end(peer, lines, expected):           # Review Focus 2
    assert client_address(peer, lines, (V,)) == expected


def test_with_no_forwarder_named_the_last_entry_is_the_client():
    assert client_address("127.0.0.1", [f"192.168.1.50, {V}"], ()) == (V, True)


def test_the_unsigned_limit_is_by_the_clients_address_and_a_forged_list_moves_no_bucket(tmp_path):   # Review Focus 2
    ctx = as_loopback(make_ctx(tmp_path))
    async def go():
        async with client_for(build_app(ctx)) as c:
            for i in range(60):        # one peer of hera's route, each time under another forged list
                r = await c.get("/v1/sync", headers={FORWARDED: f"10.0.0.{i}, {V}, 192.168.1.77"})
                assert await refused(r) == (401, "signature_missing")
            r = await c.get("/v1/sync", headers={FORWARDED: f"10.0.0.99, {V}, 192.168.1.77"})
            assert await refused(r) == (429, "rate_limited")
            r = await c.get("/v1/sync", headers=forwarded("192.168.1.50"))     # another client, through Vulcan
            assert await refused(r) == (401, "signature_missing")
    run(go())


def test_a_production_request_with_no_forwarded_address_is_its_peers_and_is_logged_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert ctx.unforwarded is False
            for _ in range(2):
                assert await refused(await c.get("/v1/sync")) == (401, "signature_missing")
    run(go())
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    assert ctx.unforwarded is True and events.count("proxy.no_forwarded_address") == 1


def test_development_takes_a_request_with_no_forwarded_address_as_the_direct_way_in(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = as_loopback(make_ctx(tmp_path, "dev"))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refused(await c.get("/v1/sync")) == (401, "signature_missing")
    run(go())
    log_event("test.listening")                                                # the positive beside the negative
    events = [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"]
    assert ctx.unforwarded is False and events == ["test.listening"]


def test_the_addresses_mode_never_reads_the_header(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.addresses = AddressLimiter(per_minute=300, burst=2)
    async def go():
        async with client_for(build_app(ctx)) as c:
            codes = [await refused(await c.get("/v1/sync", headers={FORWARDED: f"10.0.0.{i}"})) for i in range(3)]
            assert codes == [(401, "signature_missing")] * 2 + [(429, "rate_limited")]   # all three are the peer's
    run(go())
```

`tests/test_limits.py`, beside `test_addresses_have_a_bucket_each_of_300_a_minute_bursts_of_60` (it imports `BUCKETS_MOST`):

```python
def test_the_address_buckets_stay_bounded_by_dropping_those_that_are_full_again():
    limiter = AddressLimiter()
    for i in range(BUCKETS_MOST + 1):                       # each has spent one, so none is full and none is dropped
        assert limiter.take(f"10.{i // 62500}.{i // 250 % 250}.{i % 250}", 1000.0)
    assert len(limiter._buckets) == BUCKETS_MOST + 1
    assert limiter.take("192.168.1.78", 1061.0)             # a minute on, every earlier bucket is full again
    assert list(limiter._buckets) == ["192.168.1.78"]
    assert all(limiter.take("10.0.0.0", 1061.0) for _ in range(60)) and not limiter.take("10.0.0.0", 1061.0)
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_proxy.py tests/test_limits.py -q`
Expected: FAIL at the import of `agent_inbox.proxy`.

- [ ] **Step 3: Implement**

- `agent_inbox/proxy.py`: `client_address` by the five rules of Produces, with a module docstring that says why the end is read (hera's nginx appends its own peer, `$proxy_add_x_forwarded_for`; Vulcan's nginx sets the header, replacing the client's) and what the function cannot stop (a process on hera itself, which is a loopback peer and writes the header: the design's 5.6, "H2 after the change").
- `api/app._caps`: where it reads `address = request.remote or ""` it now reads the client's address: in `addresses` mode that same value; in `loopback` mode `client_address(request.remote or "", request.headers.getall(FORWARDED, []), ctx.cfg.forwarders)`, and where the request carried none and `ctx.cfg.env == "prod"`, `ctx.unforwarded` is set and logged at its first turning. It keeps the address as `request[CLIENT]`; the in-flight count and the rate are both by it. `client_of` reads `request[CLIENT]`, and for a request the caps refused before reading it, falls back to `request.remote or ""`.
- `limits.py`: `TokenBucket.full`, `BUCKETS_MOST`, and the drop in `AddressLimiter.take`; its docstring no longer says that the addresses are the home network's alone.

- [ ] **Step 4: Amend the contracts**

- C0.7 gains the paragraph **The client's address** (CC-77): the five rules, in the contracts' words; the header's name; that Vulcan's nginx sets it and hera's appends; that the limits before authentication (C3.1) and H2 (C7.3) are by this address; that with no header in production the gateway logs `proxy.no_forwarded_address` once and health's `proxy` reads `no_forwarded_address` until the next start (C10.1), and in development that is the direct way in; and plainly, what it does not stop: a process on hera.
- C3.1's caps bullet: "requests per source address" becomes the client's address of C0.7 in `loopback` mode, the numbers unchanged: 300 a minute, bursts of 60, four bodies in flight.
- C13 gains `- **CC-77.**`.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_proxy.py tests/test_limits.py tests/test_app.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/proxy.py gateway/agent_inbox/api/app.py gateway/agent_inbox/limits.py gateway/agent_inbox/context.py gateway/tests/test_proxy.py gateway/tests/test_limits.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the client's address from the forwarded header's end, and the unsigned limit by it" -m "$TRAILERS" -- <the same paths>
```

### Task 5: Static routes, each explicit, served unsigned (5.6 rows 3 and 4; 12.2)

**Files:**
- Create: `agent_inbox/api/static.py`
- Modify: `agent_inbox/api/app.py` (`build_app`, `_authenticate`, new `_static_call`, the module docstring), `agent_inbox/context.py`, the contracts (C0.7, C3.1, C13)
- Test: `tests/test_static.py` (new), `tests/test_server.py`

**Interfaces:**
- Consumes: `Config.web_root`, `Config.env`, `Config.listen`; `as_loopback`, `web_bundle`, `ASSET`, `BUNDLE_ID` (Task 2).
- Produces, in `agent_inbox/api/static.py`:
  - `PAGES = ("/", "/stream", "/item/{tag}", "/history", "/fleet", "/health", "/settings", "/pair")`, each serving `index.html`; `FILES = {"/sw.js": "sw.js", "/manifest.webmanifest": "manifest.webmanifest", "/build.json": "build.json"}`; `DIRS = {"/assets/{file}": "assets", "/icons/{file}": "icons"}`; `CANONICAL: frozenset[str]`, the thirteen canonical paths of the three.
  - `NAME = r"[A-Za-z0-9][A-Za-z0-9._-]{0,127}"`, a file's name; a tag in a path is `[0-9a-f]{16}`. Both are the routes' own patterns (`/item/{tag:[0-9a-f]{16}}`, `/assets/{file:<NAME>}`), so a path out of them is no static route.
  - `TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png"}`.
  - `NO_CACHE = "no-cache"`; `IMMUTABLE = "public, max-age=31536000, immutable"`: `Cache-Control` is `IMMUTABLE` for a file of `assets/` and `NO_CACHE` for every other file served.
  - `class BundleError(RuntimeError)`.
  - `class Bundle`: `get(rel: str) -> bytes | None`, the file at the bundle's relative path `rel` (`index.html`, `assets/<name>`), None where the bundle serves none; `bundle_id() -> str | None`, `build.json`'s `bundle`, None where there is none in its form.
  - `load_bundle(cfg: Config) -> Bundle`: in production the bundle read once, whole, into memory, or `BundleError` naming what is missing; in development a bundle that looks each file up as it is asked.
  - `routes(ctx: Context, bundle: Bundle) -> list[web.RouteDef]`: the thirteen, each `web.get(..., allow_head=False)`. A file the bundle does not serve is `GatewayError("not_found")`.
- Produces, elsewhere: `Context.bundle: Bundle | None = None`, which `build_app` sets in `loopback` mode (`load_bundle`, unless the context has one) before it adds the static routes; `api.app._static_call(request) -> bool`.

- [ ] **Step 1: Write the failing tests**

`tests/test_static.py`:

```python
import json

import pytest
from yarl import URL

from agent_inbox.api import static
from agent_inbox.api.app import build_app
from tests.helpers import ASSET, BUNDLE_ID, as_loopback, client_for, make_ctx, run

PAGES = ["/", "/stream", "/item/0123456789abcdef", "/history", "/fleet", "/health", "/settings", "/pair", "/pair?x=1"]
FILES = [("/assets/" + ASSET, "assets/" + ASSET, "text/javascript; charset=utf-8", static.IMMUTABLE),
         ("/sw.js", "sw.js", "text/javascript; charset=utf-8", "no-cache"),
         ("/manifest.webmanifest", "manifest.webmanifest", "application/manifest+json", "no-cache"),
         ("/build.json", "build.json", "application/json", "no-cache"),
         ("/icons/icon-192.png", "icons/icon-192.png", "image/png", "no-cache")]
# What must never be served. Dots are sent percent-encoded: a client's URL library folds a literal `..` away before
# it is sent, and the router matches the decoded path, so both spellings are one path to it.
OUTSIDE = ["/assets/%2e%2e%2Fbuild.json", "/assets/%2e%2e/build.json", "/assets/%2e%2e", "/assets/.hidden.js",
           "/assets/app.js.map", "/assets/secret.txt", "/assets/link.js", "/assets/sub/app.js", "/assets/", "/assets",
           "/icons/%2e%2e%2F%2e%2e%2Fgateway.toml", "/index.html", "/gateway.toml", "/inbox.sqlite3", "/tag.key",
           "/item/not-a-tag", "/item/0123456789ABCDEF", "/item/0123456789abcdef/x", "/stream/", "/pair/x", "/v1",
           "/sw.js/", "/" + "a" * 200]


def served(tmp_path, env="prod"):
    return as_loopback(make_ctx(tmp_path, env))


def test_each_static_route_serves_its_file_unsigned_with_its_type(tmp_path):
    ctx = served(tmp_path)
    root = ctx.cfg.web_root
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path in PAGES:
                r = await c.get(path)
                assert (r.status, r.headers["Content-Type"], r.headers["Cache-Control"], await r.read()) == (
                    200, "text/html; charset=utf-8", "no-cache", (root / "index.html").read_bytes()), path
            for path, rel, kind, cache in FILES:
                r = await c.get(path)
                assert (r.status, r.headers["Content-Type"], r.headers["Cache-Control"], await r.read()) == (
                    200, kind, cache, (root / rel).read_bytes()), path
    run(go())
    assert ctx.bundle.bundle_id() == BUNDLE_ID


def test_the_static_routes_are_exactly_the_listed_ones_and_none_is_a_catch_all(tmp_path):     # Review Focus 1
    listed = {"/", "/stream", "/item/{tag}", "/history", "/fleet", "/health", "/settings", "/pair", "/assets/{file}",
              "/sw.js", "/manifest.webmanifest", "/build.json", "/icons/{file}"}
    assert static.CANONICAL == listed
    routes = list(build_app(served(tmp_path / "web")).router.routes())
    unsigned = [route for route in routes if route.resource.canonical in static.CANONICAL]
    assert {route.resource.canonical for route in unsigned} == listed and len(unsigned) == 13
    assert all(route.method == "GET" for route in unsigned)
    assert all(canonical.startswith("/v1/") for canonical in {r.resource.canonical for r in routes} - listed)
    native = build_app(make_ctx(tmp_path / "native")).router.routes()
    assert not {route.resource.canonical for route in native} & listed                         # none in addresses mode


@pytest.mark.parametrize("env", ["prod", "dev"])
def test_nothing_outside_the_bundles_listed_files_is_ever_served(tmp_path, env):               # Review Focus 1
    ctx = served(tmp_path, env)
    assets = ctx.cfg.web_root / "assets"
    (tmp_path / "secret.js").write_text("export const secret = 1;\n")       # beside the bundle, not in it
    (assets / "link.js").symlink_to(tmp_path / "secret.js")                 # a link that leaves the bundle
    for name in (".hidden.js", "app.js.map", "secret.txt"):
        (assets / name).write_text("x")
    (assets / "sub").mkdir()
    (assets / "sub" / "app.js").write_text("x")
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path in OUTSIDE:
                r = await c.get(URL(path, encoded=True))
                assert r.status in (401, 404), path
                assert (await r.json())["error"]["code"] in ("signature_missing", "not_found"), path
            for method in ("POST", "PUT", "DELETE", "HEAD"):                # a static route takes GET alone
                assert (await c.request(method, "/pair")).status == 401, method
    run(go())


@pytest.mark.parametrize("gone", ["index.html", "build.json", "sw.js", "manifest.webmanifest", "assets/" + ASSET,
                                  "icons/icon-192.png"])
def test_production_refuses_a_bundle_that_is_not_whole_and_development_serves_what_is_there(tmp_path, gone):
    prod = served(tmp_path / "prod")
    (prod.cfg.web_root / gone).unlink()
    with pytest.raises(static.BundleError):
        build_app(prod)
    dev = served(tmp_path / "dev", "dev")
    (dev.cfg.web_root / gone).unlink()
    async def go():
        async with client_for(build_app(dev)) as c:
            r = await c.get("/" if gone == "index.html" else "/" + gone)
            assert (r.status, (await r.json())["error"]["code"]) == (404, "not_found")
            assert (await c.get("/pair")).status == (404 if gone == "index.html" else 200)
    run(go())


@pytest.mark.parametrize("text", ["{", "[]", '{"bundle": "AB", "files": []}', '{"bundle": "' + BUNDLE_ID + '"}',
                                  '{"bundle": "' + BUNDLE_ID + '", "files": ["assets/' + ASSET + '"]}',
                                  '{"bundle": "' + BUNDLE_ID + '", "files": ["/assets/none.js"]}'])
def test_a_build_json_out_of_its_form_stops_production(tmp_path, text):
    ctx = served(tmp_path)
    (ctx.cfg.web_root / "build.json").write_text(text)
    with pytest.raises(static.BundleError):
        build_app(ctx)


def test_production_serves_from_memory_and_development_looks_each_file_up(tmp_path):
    prod, dev = served(tmp_path / "prod"), served(tmp_path / "dev", "dev")
    async def late(ctx):
        async with client_for(build_app(ctx)) as c:
            (ctx.cfg.web_root / "assets" / "late-1.js").write_text("export {};\n")     # written after the start
            (ctx.cfg.web_root / "build.json").write_text(json.dumps({"bundle": "cd" * 32, "files": []}))
            return (await c.get("/assets/late-1.js")).status, ctx.bundle.bundle_id()
    assert run(late(prod)) == (404, BUNDLE_ID)
    assert run(late(dev)) == (200, "cd" * 32)
    (dev.cfg.web_root / "build.json").write_text("{")
    assert dev.bundle.bundle_id() is None
```

`tests/test_server.py`:

```python
def test_a_production_start_without_a_whole_bundle_fails_before_anything_is_recovered(tmp_path, monkeypatch):
    ctx = as_loopback(serving_ctx(tmp_path, monkeypatch), port=0)
    (ctx.cfg.web_root / "index.html").unlink()
    with pytest.raises(static.BundleError):
        run(server.serve_context(ctx, None))
    assert logged(tmp_path, "server.recovered") == []
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_static.py -q`
Expected: FAIL at the import of `agent_inbox.api.static`.

- [ ] **Step 3: Implement `agent_inbox/api/static.py`**

- **What a bundle serves**, in both environments: `index.html`, `sw.js`, `manifest.webmanifest` and `build.json` at the root, and each entry directly under `assets/` and `icons/` whose name matches `NAME` whole and ends in an extension of `TYPES`. A file is read only where its resolved path lies under the resolved root and is a regular file; anything else, a link that leaves the root, a directory, a name out of form or a type not listed, is not served and is no error.
- **Production** (`cfg.env == "prod"`): the table is read once. `BundleError` where the root is no directory, where one of the four root files is not served, where `build.json` is not a JSON object whose `bundle` is 64 lowercase hex and whose `files` is a list of texts each beginning `/`, or where a path of `files` names no file of the table (its leading `/` dropped). The error's text names the file or the key and never a file's content.
- **Development**: `get` looks the file up at each call by the same rule; `bundle_id` reads `build.json` again whenever its size or modification time has changed since the last read.
- A handler answers with `web.Response(body=..., headers={"Content-Type": ..., "Cache-Control": ...})`.

- [ ] **Step 4: Implement the exemption in `agent_inbox/api/app.py`**

- `_static_call(request) -> bool`: the request's method is `GET`, a route took it (`request.match_info.route.resource` is not None), and that resource's `canonical` is in `static.CANONICAL`. So a path that only spells a static route's name where none is registered, as in `addresses` mode, stays a signed call.
- `_authenticate` lets a `_static_call` pass unsigned, beside `_ha_call`. The caps are not changed: a static request is counted by its client's address as any request is.
- `build_app`: in `loopback` mode, the bundle and the routes, as Produces says. The module docstring's third bullet names the static routes beside Home Assistant's calls.

- [ ] **Step 5: Amend the contracts**

- C0.7 gains **Static routes** (CC-78): the thirteen, as a table of path, file, `Content-Type` and `Cache-Control`; that they are served unsigned, to GET alone, and only in `loopback` mode; that there is no catch-all, so every other path is a call of C3.1 and 401 `signature_missing` unsigned; the bundle's rule of Step 3 and `build.json`'s form; production's start refused without a whole bundle, development's lookup at each request.
- C3.1's **Signing** bullet gains the static routes beside `/v1/ha/*`, by the route's canonical path; its table gains one row, `GET` the static routes of C0.7, key none, success 200.
- C13 gains `- **CC-78.**`.

- [ ] **Step 6: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_static.py tests/test_server.py tests/test_app.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. `tests/test_app.py::test_a_call_no_route_takes_is_a_sig_call_then_not_found` passes unchanged.

- [ ] **Step 7: Commit**

```bash
git add gateway/agent_inbox/api/static.py gateway/agent_inbox/api/app.py gateway/agent_inbox/context.py gateway/tests/test_static.py gateway/tests/test_server.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: thirteen explicit static routes, served unsigned from the bundle" -m "$TRAILERS" -- <the same paths>
```

### Task 6: The headers on every response (5.6 row 5; 6.1's P4 and P6; E5, E11, E12)

**Files:**
- Modify: `agent_inbox/api/app.py` (`build_app`, new `_headers`), the contracts (C0.7, C2.4)
- Test: `tests/test_headers.py` (new; the design names this file)

**Interfaces:**
- Consumes: `_static_call` (Task 5), `proxy.FORWARDED` (Task 4), `Config.origin`.
- Produces, in `agent_inbox/api/app.py`:
  - `CSP`, one line, the directives joined by `; `: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types inbox`.
  - `SECURITY_HEADERS: dict[str, str]`: `Content-Security-Policy` `CSP`, `X-Content-Type-Options` `nosniff`, `Referrer-Policy` `no-referrer`, `Cross-Origin-Opener-Policy` `same-origin`, `Cross-Origin-Resource-Policy` `same-origin`. `HSTS = "max-age=31536000"`.
  - `_headers(ctx) -> Callable[[web.Request, web.StreamResponse], Awaitable[None]]`, appended to `app.on_response_prepare` by `build_app` in `loopback` mode alone. For every response: each of `SECURITY_HEADERS`, set over whatever was there; `Strict-Transport-Security: max-age=31536000` where `cfg.origin` begins `https://` and the request carried `X-Forwarded-For`, and not otherwise; `Cache-Control` left as its handler set it for a static route's 200 and `no-store` for every other response; `X-Accel-Buffering: no` on a response of `text/event-stream`; and no `Server` header: aiohttp's own, `Python/<version> aiohttp/<version>`, which it sets as it prepares the headers and before this hook runs (`aiohttp/web_response.py`, `_start`), is removed, so that the page's origin names no version. In `addresses` mode it stays as it is.

- [ ] **Step 1: Write the failing tests**

`tests/test_headers.py`:

```python
import re

from agent_inbox.api.app import build_app
from agent_inbox.limits import AddressLimiter
from tests.helpers import ASSET, CTX_NOW, FORWARDER, as_loopback, client_for, enrol, forwarded, make_ctx, run, signed
from tests.test_app import with_routes

EXPECTED = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
                               "connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; "
                               "form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; "
                               "trusted-types inbox",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Resource-Policy": "same-origin"}
NOW = int(CTX_NOW)


def carried(r):
    return {name: r.headers.get(name) for name in EXPECTED}


def sample(canonical):
    """A path that the route of `canonical` takes."""
    given = {"{tag}": "0123456789abcdef", "{file}": ASSET}
    return re.sub(r"\{[a-z_]+\}", lambda found: given.get(found[0], "x"), canonical)


def web(tmp_path):
    """A loopback context and a device that can sign: enrolled before the mode is turned (Conventions)."""
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    return as_loopback(ctx), device


def test_every_route_answers_with_the_headers_signed_or_not(tmp_path):
    ctx, _ = web(tmp_path)
    app = build_app(ctx)
    calls = sorted({(route.method, sample(route.resource.canonical)) for route in app.router.routes()})
    assert len(calls) > 40
    async def go():
        async with client_for(app) as c:
            for i, (method, path) in enumerate(calls):              # each from its own address: the limit is not met
                r = await c.request(method, path, headers=forwarded(f"10.1.{i // 250}.{i % 250}"))
                assert carried(r) == EXPECTED and "Server" not in r.headers, (method, path)
                assert r.headers["Strict-Transport-Security"] == "max-age=31536000", (method, path)
                if path.startswith("/v1/"):
                    assert r.headers["Cache-Control"] == "no-store", (method, path)
    run(go())


def test_each_refusal_status_carries_them_and_is_never_stored(tmp_path):
    ctx, d = web(tmp_path)
    async def boom(request):
        raise RuntimeError("a fault of the gateway's own")
    def call(c, method, path, key="sig", scalar=1, **more):
        return signed(c, method, path, keyid=f"{d}.{key}", scalar=scalar, created=NOW, **more)
    async def go():
        async with client_for(with_routes(ctx, ("GET", "/v1/boom", boom))) as c:
            answers = [await call(c, "GET", "/v1/items"),                                       # 400 malformed
                       await c.get("/v1/sync"),                                                 # 401
                       await call(c, "POST", "/v1/breaker/reset", body=b"{}"),                  # 403 roster_required
                       await call(c, "GET", "/v1/nothing-here"),                                # 404
                       await c.get("/assets/none.js"),                                          # 404, a static route's
                       await call(c, "POST", "/v1/breaker/reset", "roster", 2, body=b"{}"),     # 409
                       await call(c, "GET", "/v1/sync", query="after=999999&limit=1&audit_after=0&build=dev"),   # 410
                       await call(c, "POST", "/v1/breaker/reset", "roster", 2, body=b"x" * (64 * 1024 + 1)),     # 413
                       await call(c, "GET", "/v1/boom"),                                        # 500
                       await c.post("/pair")]                                                   # 401: no such call
            assert [r.status for r in answers] == [400, 401, 403, 404, 404, 409, 410, 413, 500, 401]
            ctx.addresses = AddressLimiter(per_minute=300, burst=0)
            answers.append(await c.get("/v1/sync"))                                             # 429
            assert answers[-1].status == 429
            for r in answers:
                assert carried(r) == EXPECTED and r.headers["Cache-Control"] == "no-store", r.status
                assert "Server" not in r.headers, r.status             # no refusal names Python's or aiohttp's version
    run(go())


def test_the_stream_carries_them_before_its_first_byte_unbuffered_and_never_stored(tmp_path):
    ctx, d = web(tmp_path)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/stream", query="after=0", keyid=d + ".sig", scalar=1, created=NOW)
            assert r.status == 200 and carried(r) == EXPECTED and "Server" not in r.headers
            assert (r.headers["Content-Type"], r.headers["Cache-Control"], r.headers["X-Accel-Buffering"]) == (
                "text/event-stream", "no-store", "no")
            assert (await r.content.readline()).startswith(b"id: ")
            r.close()
    run(go())


def test_hsts_goes_only_with_an_https_origin_on_a_request_that_carried_a_forwarded_address(tmp_path):
    staging = "https://inbox-dev.vulcan.lan"
    prod = as_loopback(make_ctx(tmp_path / "prod"))
    staged = as_loopback(make_ctx(tmp_path / "staged", "dev"), origin=staging,
                         origins=(staging, "http://127.0.0.1:7444"), forwarders=(FORWARDER,))
    direct = as_loopback(make_ctx(tmp_path / "direct", "dev"))
    async def got(ctx, headers):
        async with client_for(build_app(ctx)) as c:
            return (await c.get("/pair", headers=headers)).headers.get("Strict-Transport-Security")
    through = forwarded("192.168.1.50")
    assert run(got(prod, through)) == "max-age=31536000" and run(got(prod, {})) is None
    assert run(got(staged, through)) == "max-age=31536000"
    assert run(got(staged, {})) is None                    # the same gateway, reached on hera itself
    assert run(got(direct, through)) is None               # an http origin sends none


def test_the_cache_rules(tmp_path):                        # 6.1's P6
    ctx, _ = web(tmp_path)
    rules = [("/", "no-cache"), ("/pair", "no-cache"), ("/sw.js", "no-cache"), ("/build.json", "no-cache"),
             ("/manifest.webmanifest", "no-cache"), ("/icons/icon-192.png", "no-cache"),
             ("/assets/" + ASSET, "public, max-age=31536000, immutable"), ("/assets/none.js", "no-store"),
             ("/v1/sync", "no-store"), ("/nowhere", "no-store")]
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path, rule in rules:
                assert (await c.get(path)).headers["Cache-Control"] == rule, path
    run(go())


def test_the_addresses_mode_answers_as_it_did_with_none_of_them(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    added = [*EXPECTED, "Strict-Transport-Security", "X-Accel-Buffering"]
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await c.get("/v1/sync", headers=forwarded("192.168.1.50"))
            assert not [name for name in [*added, "Cache-Control"] if name in r.headers]
            assert "aiohttp" in r.headers["Server"]                    # aiohttp's own, left as it is in this mode
            r = await signed(c, "GET", "/v1/stream", query="after=0", keyid=d + ".sig", scalar=1, created=NOW)
            assert not [name for name in added if name in r.headers] and r.headers["Cache-Control"] == "no-cache"
            assert "aiohttp" in r.headers["Server"]
            r.close()
    run(go())
```

A stream is opened and left as `tests/test_sync.py` opens and leaves its own; where that file ends a stream otherwise than by `r.close()`, the implementer follows it.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_headers.py -q`
Expected: FAIL on `carried(r) == EXPECTED`: no header is set, and `Server` is there.

- [ ] **Step 3: Implement `_headers` and register it**, as Produces says. It is a hook of `on_response_prepare` and not a middleware (Corrections 1); its docstring says so, and names the one residue. `Server` is taken out of the response's own headers in the hook (`response.headers.popall("Server", None)`); the tests above are what hold that to aiohttp's order of preparing, should a later aiohttp set the header after the hook.

- [ ] **Step 4: Amend the contracts**

- C0.7 gains **Headers**: the five and their exact values; HSTS and its two conditions; the cache rules; `X-Accel-Buffering: no` on the stream; that no response of the web mode carries a `Server` header; that neither nginx hop adds a header; that `addresses` mode sends none of the five and keeps aiohttp's `Server`; and the residue of Corrections 1.
- C2.4, under the stream: in `loopback` mode its response is `Cache-Control: no-store` with `X-Accel-Buffering: no`, so that no proxy holds a frame back.
- C13: CC-78's line gains the headers.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_headers.py tests/test_static.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/api/app.py gateway/tests/test_headers.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the page's security headers and cache rules on every response of the web mode, and no Server header" -m "$TRAILERS" -- <the same paths>
```

### Task 7: The limit for each device (5.6 row 7)

**Files:**
- Modify: `agent_inbox/limits.py` (new `DeviceRequests`), `agent_inbox/context.py`, `agent_inbox/api/app.py` (`_authenticate`), the contracts (C3.1)
- Test: `tests/test_device_requests.py` (new)

**Interfaces:**
- Consumes: `limits.TokenBucket`, `_bucket`; `forwarded` (Task 2).
- Produces:
  - `limits.DEVICE_PER_MINUTE, limits.DEVICE_BURST = 600, 120`.
  - `limits.DeviceRequests`: `take(device_id: str, now: float) -> None` counts one request of the device, or raises `GatewayError("rate_limited", retry_after_s=n, n=n)`, `n` the whole seconds until one would be taken, and spends nothing. In memory, one bucket a device.
  - `Context.device_requests: DeviceRequests`, a field with a default factory.
  - `_authenticate`, in `loopback` mode alone: once the nonce is fresh, and before the pending device's refusal, `ctx.device_requests.take(key.device_id, now)` for a key that is a device's. A `pair:` key is no device's and is not counted; a request refused before its nonce spends nothing.

- [ ] **Step 1: Write the failing tests**

`tests/test_device_requests.py`:

```python
import pytest

from agent_inbox.api.app import build_app
from agent_inbox.ids import new_token
from agent_inbox.limits import AddressLimiter, DeviceRequests
from agent_inbox.vocab import GatewayError
from tests.helpers import CTX_NOW, as_loopback, client_for, enrol, forwarded, make_ctx, run, sign_headers

D = "7c1e2b9a40d3"


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


def call(c, i, keyid, scalar):
    """A signed GET of a path no route takes, the i-th, each through Vulcan from another client's address."""
    headers = sign_headers("GET", "/v1/nothing-here", "", b"", keyid, scalar, int(CTX_NOW), new_token())
    return c.get("/v1/nothing-here", headers={**headers, **forwarded(f"10.2.{i // 250}.{i % 250}")})


def test_a_device_has_600_requests_a_minute_in_bursts_of_120():
    limiter = DeviceRequests()
    for _ in range(120):
        limiter.take(D, 1000.0)
    with pytest.raises(GatewayError) as over:
        limiter.take(D, 1000.0)
    assert (over.value.code, over.value.retry_after_s, over.value.args_) == ("rate_limited", 1, {"n": 1})
    limiter.take(D, 1000.1)                      # 600 a minute: one every 100 ms
    limiter.take("ffffffffffff", 1000.0)         # another device's are its own


def test_the_device_limit_counts_verified_requests_whatever_address_each_came_by(tmp_path):
    ctx = make_ctx(tmp_path)
    d, other = enrol(ctx), enrol(ctx, 4, 5)
    as_loopback(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for i in range(200):                 # another key's signatures under the device's key id spend nothing
                assert await refused(await call(c, i, d + ".sig", 3)) == (401, "signature_invalid")
            for i in range(200, 320):
                assert await refused(await call(c, i, d + ".sig", 1)) == (404, "not_found")
            r = await call(c, 320, d + ".sig", 1)                               # the 121st, from yet another address
            assert await refused(r) == (429, "rate_limited") and (await r.json())["error"]["retry_after_s"] == 1
            assert await refused(await call(c, 321, other + ".sig", 4)) == (404, "not_found")
            ctx.clock.advance(0.1)
            assert await refused(await call(c, 322, d + ".sig", 1)) == (404, "not_found")
    run(go())


def test_the_addresses_mode_has_no_device_limit(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    ctx.addresses = AddressLimiter(per_minute=6000, burst=6000)                 # the address limit out of the way
    async def go():
        async with client_for(build_app(ctx)) as c:
            for i in range(130):
                assert await refused(await call(c, i, d + ".sig", 1)) == (404, "not_found")
    run(go())
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_device_requests.py -q`
Expected: FAIL at the import of `DeviceRequests`.

- [ ] **Step 3: Implement** the names of Produces. `DeviceRequests.take` refuses through `limits._take_all`, as the paced reads do.

- [ ] **Step 4: Amend the contracts**: C3.1 gains, after the caps, **The limit for each device** (CC-77, with the client's address): in `loopback` mode each device has 600 signed requests a minute with bursts of 120, counted once a request is verified and its nonce taken, whatever address it came by; one beyond is 429 `rate_limited` with its `{n}` and `retry_after_s`; the paced reads of C3.2 stand beside it. CC-77's line in C13 gains the limit.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_device_requests.py tests/test_limits.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/limits.py gateway/agent_inbox/context.py gateway/agent_inbox/api/app.py gateway/tests/test_device_requests.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: 600 signed requests a minute for each device, in the web mode" -m "$TRAILERS" -- <the same paths>
```

### Task 8: Schema version 10: the name kept with a pairing code (5.6 row 9)

**Files:**
- Modify: `agent_inbox/store.py` (`SCHEMA_VERSION`, `SCHEMA`, the version comment, `open_store`, new `_migrate_from_9`)
- Test: `tests/test_store.py`, `tests/test_reads.py` (one line)

**Interfaces:**
- Consumes: `_add_columns`, `meta_set`.
- Produces: `SCHEMA_VERSION = "10"`; `pair_codes` gains `name TEXT`, last, null for a code issued without one and for every row of a version 9 store; `_ADDED_IN_10 = (("pair_codes", "name", "TEXT"),)`; `_migrate_from_9(db)`. The version comment says that version 10 adds the name that `agent-inbox pair` gives a web device (C6.2), and that version 11 is the push plan's.

- [ ] **Step 1: Write the failing test**

`tests/test_store.py`, beside the other migrations' tests (`columns` is that file's):

```python
def test_a_version_9_store_gains_the_pair_codes_name_at_version_10(tmp_path):
    path = tmp_path / "inbox.sqlite3"
    with closing(open_store(path)) as new:
        made = (meta_get(new, "schema_version"), columns(new))
        with txn(new):                                       # a version 9 store: the column gone, a code in it
            new.execute("ALTER TABLE pair_codes DROP COLUMN name")
            new.execute("INSERT INTO pair_codes (code_sha256, expires_at) VALUES ('c0de', 1.0)")
            meta_set(new, "schema_version", "9")
    assert made[0] == "10"
    with closing(open_store(path)) as db:
        assert (meta_get(db, "schema_version"), columns(db)) == made
        assert db.execute("SELECT name FROM pair_codes WHERE code_sha256 = 'c0de'").fetchone()["name"] is None
```

The existing pins change because the version moved, and for no other reason: every assertion that the schema version is `"9"` in `tests/test_store.py` (its lines 36, 112, 188, 441, 514, 539, 562, 803 and 867 at 40bd6f2) and `tests/test_reads.py:870` becomes `"10"`, each with a comment line `# amended for the web plan: version 10 adds pair_codes.name`; and `tests/test_store.py:113`, which sets "the version after" to prove its refusal, sets `"11"`. `tests/test_store.py:733` is not one of them: it is an audit base's seq.

- [ ] **Step 2: Run it to see it fail**

Run: `.venv/bin/python -m pytest -W error tests/test_store.py -q -k version_9_store`
Expected: FAIL: `no such column: name`.

- [ ] **Step 3: Implement** the names of Produces; `open_store` runs `_migrate_from_9` after `_migrate_from_8`, and its docstring names the step.

- [ ] **Step 4: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_store.py tests/test_reads.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add gateway/agent_inbox/store.py gateway/tests/test_store.py gateway/tests/test_reads.py
git commit -S -m "gateway: schema version 10, the name kept with a pairing code" -m "$TRAILERS" -- <the same paths>
```

### Task 9: Comparison code v2, vector P2, the web link and the name kept with the code (5.2; 5.6 row 8, first half; E3, E23)

**Files:**
- Modify: `agent_inbox/pairing.py` (`PairTicket`, `issue_pair_code`, new `comparison_code_v2` and `pair_urls`), the contracts (C6.1, C6.3, C12, C13)
- Test: `tests/test_web_pairing.py` (new)

**Interfaces:**
- Consumes: `Config.listen`, `Config.origins` (Task 2); `pair_codes.name` (Task 8); `as_loopback`, `WEB_ORIGIN` (Task 2).
- Produces, in `agent_inbox/pairing.py`:
  - `COMPARISON_TEXT_V2 = "agent-inbox pair v2"`.
  - `comparison_code_v2(code: str, sig_key: str, origin: str) -> str`: six digits from the four lines `COMPARISON_TEXT_V2`, `code`, `sig_key`, `origin`, joined by LF and encoded UTF-8, by v1's own arithmetic: the first 8 bytes of the SHA-256 as a big-endian integer, modulo 1,000,000, with leading zeros.
  - `pair_urls(cfg: Config, code: str, pin: str | None, exp: int) -> tuple[str, ...]`: in `addresses` mode `(pair_url(cfg, code, pin, exp),)`; in `loopback` mode `f"{origin}/pair#{code}"` for each of `cfg.origins`, in their order, `cfg.origin`'s first.
  - `PairTicket` gains `urls: tuple[str, ...]`, every link; `url` stays, and is `urls[0]`.
  - `issue_pair_code(db, cfg, pin: str | None, now, rekey: str | None = None, name: str | None = None) -> PairTicket`: `name` is kept in the code's row as given, null without one.

- [ ] **Step 1: Write the failing tests**

`tests/test_web_pairing.py`:

```python
import hashlib
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.canonical import sha256_hex
from agent_inbox.clock import ts
from agent_inbox.health import Health
from agent_inbox.pairing import (awaiting_terminal, begin_pairing, build_report, comparison_code, comparison_code_v2,
                                 confirm_pairing, issue_pair_code, lookup_key, pair_url, pair_urls, roster)
from agent_inbox.store import open_store
from agent_inbox.vocab import GatewayError, pair_confirm_prompt
from tests.helpers import (BUNDLE_ID, CTX_NOW, WEB_ORIGIN, as_loopback, b64url, client_for, make_ctx, open_ids,
                           point_of, run, signed)
from tests.test_pairing import PIN, ROSTER, SIG, T0, body

# Every store this module opens by its own `open_store` is closed when the test ends (conftest's `stores_closed`). A
# native context here is `make_ctx`'s, never `tests.test_pairing.setup`'s, whose store that fixture would not close.
pytestmark = pytest.mark.usefixtures("stores_closed")

CODE = "day6-mTEWr8OgGabwfPAjg"            # C12's, P1's and P2's
STAGING = "https://inbox-dev.vulcan.lan"
NOW = int(CTX_NOW)


def staged(tmp_path):
    """A development context fronted by staging: its two origins, staging's first."""
    return as_loopback(make_ctx(tmp_path, "dev"), origin=STAGING, origins=(STAGING, "http://127.0.0.1:7444"))


def test_vector_p2_is_the_comparison_code_of_a_web_pairing():
    assert comparison_code_v2(CODE, SIG, "https://inbox.vulcan.lan") == "170315"
    text = f"agent-inbox pair v2\n{CODE}\n{SIG}\nhttps://inbox.vulcan.lan"
    assert hashlib.sha256(text.encode()).hexdigest() == (
        "843dc0438dbd430ba918ffbe6356449b615404a73286b42fd06ce438ce46ab14")


def test_the_comparison_code_binds_the_origin_the_key_and_the_code():                       # Review Focus 4
    assert comparison_code_v2(CODE, SIG, STAGING) == "684802"
    assert comparison_code_v2(CODE, SIG, "http://127.0.0.1:7444") == "734394"
    assert comparison_code_v2(CODE, SIG, "https://evil.example") == "352013"
    assert comparison_code_v2(CODE, SIG, "https://inbox.vulcan.lan/") == "177922"           # no text is trimmed
    assert comparison_code_v2(CODE, b64url(point_of(4)), "https://inbox.vulcan.lan") == "969690"
    assert comparison_code_v2("A" * 22, SIG, "https://inbox.vulcan.lan") == "772575"
    assert comparison_code(CODE, SIG, ROSTER, PIN) == "239620"                              # v1 stands as it was


def test_the_web_link_is_the_origin_then_pair_with_the_code_in_the_fragment(tmp_path):
    prod = as_loopback(make_ctx(tmp_path / "prod"))
    assert pair_urls(prod.cfg, CODE, None, 1794090300) == (f"https://inbox.vulcan.lan/pair#{CODE}",)
    dev = staged(tmp_path / "dev")
    assert pair_urls(dev.cfg, CODE, None, 1794090300) == (f"{STAGING}/pair#{CODE}",
                                                          f"http://127.0.0.1:7444/pair#{CODE}")
    native = make_ctx(tmp_path / "native")
    assert pair_urls(native.cfg, CODE, PIN, 1794090300) == (pair_url(native.cfg, CODE, PIN, 1794090300),)


def test_a_code_keeps_the_terminals_name_and_its_ticket_every_link(tmp_path):
    ctx = staged(tmp_path / "dev")
    ticket = issue_pair_code(ctx.db, ctx.cfg, None, T0, name="Phone Safari")
    assert ticket.urls == pair_urls(ctx.cfg, ticket.code, None, int(T0) + 300) and ticket.url == ticket.urls[0]
    assert ctx.db.execute("SELECT name FROM pair_codes").fetchone()["name"] == "Phone Safari"
    native = make_ctx(tmp_path / "native")
    plain = issue_pair_code(native.db, native.cfg, PIN, T0)
    assert plain.urls == (plain.url,) and native.db.execute("SELECT name FROM pair_codes").fetchone()["name"] is None
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_web_pairing.py -q`
Expected: FAIL at the import of `comparison_code_v2`.

- [ ] **Step 3: Implement** the names of Produces. `pair_url`, `comparison_code` and `COMPARISON_TEXT` are not changed.

- [ ] **Step 4: Amend the contracts**

- C6.1 gains, after the native link's paragraphs, **The web link** (CC-79): in `loopback` mode `agent-inbox pair --name <name>` prints a QR code of, and on its own line, `<origin>/pair#<code>`, the one-time code in the fragment, which reaches no server and no log; a development gateway whose `origin` is not its loopback address prints its loopback link on the next line; the link has no `pin`, `env`, `gw` or `exp`.
- C6.3 gains the v2 block in the form of the v1 block, for a `web` pairing:

  ```
  input = "agent-inbox pair v2" LF code LF sig_key LF origin      (UTF-8; the exact strings of the body)
  ```

  with the sentence that `origin` is the pairing body's (C6.2), so that a page served under another name shows another code.
- C12 gains, after P1, `### P2: the comparison code of a web pairing (C6.3)`, a table in P1's form: `code` `day6-mTEWr8OgGabwfPAjg`; `sig_key` (scalar 1) as P1 has it; `origin` `https://inbox.vulcan.lan`; the input's length, 155 bytes; SHA-256 of the input `843dc0438dbd430ba918ffbe6356449b615404a73286b42fd06ce438ce46ab14`; first 8 bytes `0x843dc0438dbd430b`; comparison code `170315`, shown `170 315`; and one line under it: the same code and key under `https://inbox-dev.vulcan.lan` give `684802`, and under `http://127.0.0.1:7444`, `734394`.
- C13 gains `- **CC-79.**`: the platform `web`, its link, comparison code v2 over the code, the key and the origin, vector P2.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_web_pairing.py tests/test_pairing.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/pairing.py gateway/tests/test_web_pairing.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: comparison code v2 over the origin, vector P2, and the web pairing link" -m "$TRAILERS" -- <the same paths>
```

### Task 10: The `web` device: its pairing, its one key, its build (5.6 rows 8 and 10; E3, E22, E23; J19)

**Files:**
- Modify: `agent_inbox/pairing.py` (`PLATFORMS`, `KEY_STORAGES`, `ROSTER_GUARDS`, `_pairing_fields`, `_usable_code`, `begin_pairing`, `lookup_key`, `device_json`, `build_report`, the module docstring), `agent_inbox/vocab.py` (`pair_confirm_prompt`), `agent_inbox/api/reads.py` (`_reported_build`), `agent_inbox/builds.py` (`check_build`), `agent_inbox/health.py` (`_builds`), `tests/helpers.py` (`enrol_web`), the contracts (C2.4, C4.4, C4.6, C6.2, C6.3, C6.4, C6.5, C9.4, C13)
- Test: `tests/test_web_pairing.py`

**Interfaces:**
- Consumes: `comparison_code_v2`, `issue_pair_code(..., name=)` (Task 9); `Config.listen`, `Config.origins` (Task 2); `Context.pin`, which is None in `loopback` mode (Task 3).
- Produces, in `agent_inbox/pairing.py`:
  - `PLATFORMS` gains `"web"`, `KEY_STORAGES` gains `"webcrypto"`, `ROSTER_GUARDS` gains `"none"`; `NO_ROSTER_KEY = b""`, what a web device's row holds as its roster key.
  - `begin_pairing(db, cfg, body, keyid, pin: str | None, now, *, request_sig=None) -> dict`, its signature unchanged but for the pin's type. The rules it gains are in Step 3.
  - `build_report(build: object, *, web: bool = False) -> dict | None`: with `web`, null or `{"commit": <64 lowercase hex>, "profile_expires_at": None}` and nothing else; without, as today, so 64 hex is no native build.
  - `lookup_key`: `<device>.roster` of a device whose roster key is `NO_ROSTER_KEY` names no key: None.
  - `device_json`: `roster_key_sha256` is None for such a device; its `roster_guard` reads `none`.
- Produces, elsewhere:
  - `vocab.pair_confirm_prompt(shown, name, platform, guard, was=None)`: for the guard `none`, `Confirm on Phone Safari (web, no roster key): 239 620 matches? [y/N] `.
  - `builds.check_build`: True for a device of platform `web`, with no notice and no log. `health._builds` lists no web device.
  - `tests.helpers.enrol_web(ctx: Context, sig: int = 1, name: str = "Phone Safari") -> str`: a browser paired with a loopback context and confirmed at the terminal, both at the context's clock; its id. It issues a code with `name`, posts the body `{"code", "name": None, "platform": "web", "key_storage": "webcrypto", "roster_guard": "none", "sig_key": <scalar sig's point>, "roster_key": None, "origin": ctx.cfg.origin, "build": None, "rekey": None}` under `pair:<sig key>` with the pin None, and confirms.

- [ ] **Step 1: Write the failing tests**

`tests/test_web_pairing.py` gains (and imports `enrol_web`):

```python
def web_body(code, sig=SIG, origin=WEB_ORIGIN, **kw):
    return {"code": code, "name": None, "platform": "web", "key_storage": "webcrypto", "roster_guard": "none",
            "sig_key": sig, "roster_key": None, "origin": origin, "build": None, "rekey": None, **kw}


def code_for(ctx, name="Phone Safari"):
    return issue_pair_code(ctx.db, ctx.cfg, None, T0, name=name).code


async def refused(r):
    return r.status, (await r.json())["error"]["code"]


def test_a_browser_pairs_as_a_web_device_named_at_the_terminal_and_awaits_the_terminal_alone(tmp_path):
    ctx = as_loopback(make_ctx(tmp_path))
    first = enrol_web(ctx, 1, "Mac Chrome")                       # an active device is there: the next awaits no device
    code, key = code_for(ctx), b64url(point_of(4))
    r = begin_pairing(ctx.db, ctx.cfg, web_body(code, key), "pair:" + key, None, T0 + 10)
    assert (r["state"], r["awaiting"], r["gateway"], r["env"]) == ("pending", ["terminal"], "hera", "prod")
    assert r["comparison_code"] == comparison_code_v2(code, key, WEB_ORIGIN)
    assert awaiting_terminal(ctx.db, r["device_id"]) == ("Phone Safari", "web", "none", None)
    assert confirm_pairing(ctx.db, r["device_id"], T0 + 20) == {
        "device_id": r["device_id"], "name": "Phone Safari", "platform": "web", "key_storage": "webcrypto",
        "roster_guard": "none", "state": "active", "awaiting": [], "paired_at": ts(T0 + 20), "revoked_at": None,
        "approved_by": "terminal", "sig_key_sha256": sha256_hex(point_of(4)), "roster_key_sha256": None,
        "build": None, "rekey_pending": False}
    assert lookup_key(ctx.db, r["device_id"] + ".sig").state == "active"
    assert lookup_key(ctx.db, r["device_id"] + ".roster") is None and lookup_key(ctx.db, first + ".roster") is None
    assert ctx.db.execute("SELECT COUNT(*) FROM enrolled_keys").fetchone()[0] == 2    # one key a device


@pytest.mark.parametrize("change", [
    {"name": "Phone"}, {"roster_key": ROSTER}, {"key_storage": "software"}, {"key_storage": "secure-enclave"},
    {"roster_guard": "biometry"}, {"roster_guard": None}, {"rekey": "7c1e2b9a40d3"},
    {"build": {"commit": "dev", "profile_expires_at": None}},
    {"build": {"commit": "a" * 40, "profile_expires_at": None}},
    {"origin": None}, {"origin": 7}, {"origin": "https://evil.example"}, {"origin": WEB_ORIGIN + "/"},
    {"origin": "http://127.0.0.1:7443"}, {"origin": WEB_ORIGIN.upper()}])
def test_a_web_body_that_carries_anything_of_a_native_device_or_another_origin_is_malformed(tmp_path, change):
    # Review Focus 3
    ctx = as_loopback(make_ctx(tmp_path))
    code = code_for(ctx)
    with pytest.raises(GatewayError) as refusal:
        begin_pairing(ctx.db, ctx.cfg, web_body(code, **change), "pair:" + SIG, None, T0 + 10)
    assert refusal.value.code == "malformed" and roster(ctx.db) == []
    begin_pairing(ctx.db, ctx.cfg, web_body(code), "pair:" + SIG, None, T0 + 11)      # the refusal spent no code


@pytest.mark.parametrize("change", [
    {"key_storage": "webcrypto"}, {"roster_guard": "none"}, {"platform": "web"},
    {"platform": "web", "key_storage": "webcrypto", "roster_guard": "none", "roster_key": None, "name": None,
     "origin": WEB_ORIGIN, "build": None}])
def test_the_addresses_mode_takes_nothing_of_a_web_device(tmp_path, change):                 # Review Focus 3
    ctx = make_ctx(tmp_path)                                                   # the native mode
    code = issue_pair_code(ctx.db, ctx.cfg, PIN, T0, name="Phone Safari").code
    with pytest.raises(GatewayError) as refusal:
        begin_pairing(ctx.db, ctx.cfg, body(code, **change), "pair:" + SIG, PIN, T0 + 10)
    assert refusal.value.code == "malformed"
    assert begin_pairing(ctx.db, ctx.cfg, body(code), "pair:" + SIG, PIN, T0 + 11)["state"] == "pending"   # as ever


@pytest.mark.parametrize("platform", ["ios", "ipados", "macos", "simulator"])
def test_the_loopback_mode_takes_no_native_device(tmp_path, platform):                       # Review Focus 3
    ctx = as_loopback(make_ctx(tmp_path, "dev"))
    with pytest.raises(GatewayError) as refusal:
        begin_pairing(ctx.db, ctx.cfg, body(code_for(ctx), platform=platform, key_storage="software"),
                      "pair:" + SIG, None, T0 + 10)
    assert refusal.value.code == "malformed" and roster(ctx.db) == []


def test_the_development_gateway_takes_a_pairing_by_either_of_its_origins_and_each_shows_its_own_code(tmp_path):
    # Review Focus 4
    ctx = staged(tmp_path)
    for scalar, origin in ((1, STAGING), (4, "http://127.0.0.1:7444")):
        code, key = code_for(ctx, "pw-0"), b64url(point_of(scalar))
        r = begin_pairing(ctx.db, ctx.cfg, web_body(code, key, origin), "pair:" + key, None, T0 + 10)
        assert r["comparison_code"] == comparison_code_v2(code, key, origin)   # each origin's own (Task 9's vectors)
    assert [device["state"] for device in roster(ctx.db)] == ["pending", "pending"]


def test_the_checks_of_a_web_pairing_in_their_order(tmp_path):
    ctx = as_loopback(make_ctx(tmp_path))
    def code_of(body, keyid="pair:" + SIG, at=T0 + 10):
        with pytest.raises(GatewayError) as refusal:
            begin_pairing(ctx.db, ctx.cfg, body, keyid, None, at)
        return refusal.value.code
    unnamed = issue_pair_code(ctx.db, ctx.cfg, None, T0).code                 # a code issued with no name
    assert code_of(web_body(unnamed)) == "pair_code_invalid"
    assert code_of(web_body("A" * 22)) == "pair_code_invalid"
    assert code_of(web_body(code_for(ctx)), at=T0 + 301) == "pair_code_invalid"
    assert code_of(web_body(code_for(ctx), "A" * 87)) == "malformed_key"
    assert code_of(web_body(code_for(ctx)), "pair:" + b64url(point_of(4))) == "signature_invalid"
    enrol_web(ctx, 1)
    assert code_of(web_body(code_for(ctx))) == "key_reused"                   # scalar 1's key is a device's already


def test_a_web_device_signs_no_roster_call(tmp_path):                                         # Review Focus 3
    ctx = as_loopback(make_ctx(tmp_path))
    d = enrol_web(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            for path in (f"/v1/devices/{d}/approve", f"/v1/devices/{d}/revoke", "/v1/breaker/reset"):
                r = await signed(c, "POST", path, keyid=d + ".sig", scalar=1, created=NOW, body=b"{}")
                assert await refused(r) == (403, "roster_required")
                r = await signed(c, "POST", path, keyid=d + ".roster", scalar=1, created=NOW, body=b"{}")
                assert await refused(r) == (401, "unknown_key")
    run(go())


def test_the_terminals_question_for_a_web_device_names_no_roster_key():
    assert pair_confirm_prompt("239620", "Phone  Safari", "web", "none") == (
        "Confirm on Phone Safari (web, no roster key): 239 620 matches? [y/N] ")
    assert pair_confirm_prompt("239620", "iPhone", "ios", "biometry") == (
        "Confirm on iPhone (ios, roster key: Face ID): 239 620 matches? [y/N] ")


def test_a_web_devices_build_is_its_bundles_id_alone():
    report = {"commit": BUNDLE_ID, "profile_expires_at": None}
    assert build_report(report, web=True) == report and build_report(None, web=True) is None
    for bad in ({"commit": "dev"}, {"commit": "a" * 40}, {"commit": BUNDLE_ID.upper()}, {"commit": BUNDLE_ID + "0"},
                {"commit": BUNDLE_ID, "profile_expires_at": "2027-01-01T00:00:00.000Z"}, BUNDLE_ID):
        with pytest.raises(GatewayError):
            build_report(bad, web=True)
    with pytest.raises(GatewayError):
        build_report(report)                                                  # 64 hex is no native device's build


def test_a_browser_pairs_over_http_syncs_once_confirmed_and_its_bundle_raises_no_notice(tmp_path):
    ctx = as_loopback(make_ctx(tmp_path))
    code = issue_pair_code(ctx.db, ctx.cfg, None, CTX_NOW, name="Phone Safari").code
    raw = json.dumps(web_body(code, build={"commit": BUNDLE_ID, "profile_expires_at": None})).encode()
    def sync(c, d, build):
        return signed(c, "GET", "/v1/sync", query="after=0&limit=500&audit_after=0&" + build, keyid=d + ".sig",
                      scalar=1, created=NOW)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/pair", keyid="pair:" + SIG, scalar=1, created=NOW, body=raw)
            accepted = await r.json()
            assert r.status == 202 and accepted["comparison_code"] == comparison_code_v2(code, SIG, WEB_ORIGIN)
            d = accepted["device_id"]
            assert await refused(await sync(c, d, "build=" + BUNDLE_ID)) == (403, "device_pending")
            confirm_pairing(ctx.db, d, CTX_NOW)
            r = await sync(c, d, "build=" + BUNDLE_ID)
            assert r.status == 200
            assert (await r.json())["roster"][0]["build"] == {"commit": BUNDLE_ID, "profile_expires_at": None}
            for build in ("build=dev", "build=" + "a" * 40, "build=" + BUNDLE_ID.upper(), "x=1",
                          f"build={BUNDLE_ID}&profile_expires=2027-01-01T00:00:00.000Z"):
                assert await refused(await sync(c, d, build)) == (400, "malformed"), build
    run(go())
    assert not [item for item in open_ids(ctx) if item.startswith("pipe:build-unapproved")]
    assert Health(ctx).snapshot(CTX_NOW)["builds"] == []
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_web_pairing.py -q`
Expected: the tests of Task 9 pass; these FAIL at the import of `enrol_web`.

- [ ] **Step 3: Implement the pairing in `agent_inbox/pairing.py`**

`_pairing_fields` takes the configuration too, and a body's shape is judged before the code, as today. The rules it gains, each 400 `malformed`:

- A body whose `platform` is `web` is taken only in `loopback` mode, and any other platform only in `addresses` mode.
- A `web` body carries `key_storage` `webcrypto`, `roster_guard` `none` in so many words, `name` null, `roster_key` null, `rekey` null, and `origin`, a text that is one of `cfg.origins` exactly as written; its `build` is read with `web=True`.
- A body of any other platform carries neither `webcrypto` nor the guard `none`. Its `roster_key`, `name` and an `origin` key are read as today: an unknown key is left out (CC-3).

Then, for a `web` body, in this order: the code, which must also keep a name in its row, else `pair_code_invalid`; `sig_key` a point on P-256, else `malformed_key`; the signer `pair:<sig_key>`, else `signature_invalid`; the key never enrolled, else `key_reused`. Production's `software_key_refused` and `simulator_refused` are not asked of a `web` body. The new device takes the code's name, as `sanitize` leaves it, the platform `web`, `webcrypto`, the guard `none`, `NO_ROSTER_KEY` as its roster key and comparison code v2 over the body's `code`, `sig_key` and `origin`; it awaits `["terminal"]` whatever the roster holds; its sig key alone joins `enrolled_keys`; its `pair-begin` record has `roster_key_sha256` null. The 202 body is C6.2's, unchanged. A native pairing is as it was in every line.

- [ ] **Step 4: Implement the rest**: `lookup_key` and `device_json` as Produces says; `vocab.pair_confirm_prompt`, with `_ROSTER_GUARD_WORDS` and `roster_guard_words` left as they are; `build_report` with `web`; `api.reads._reported_build` passes `web=request[DEVICE]["platform"] == "web"`, and a web device's `profile_expires`, like a missing `build`, is `malformed`; `builds.check_build` returns True for a web device before anything else; `health._builds` passes over a web device; `tests.helpers.enrol_web`.

- [ ] **Step 5: Amend the contracts**

- C6.2: `platform` gains `web`; a paragraph **A web device's body** with the exact rule of Step 3, an example body, and the order of its refusals; `origin` named as the page's `location.origin`.
- C6.3: the terminal's question for a web device, word for word; that the page polls as the app does.
- C6.4 gains: a web device awaits the terminal alone whatever the roster holds (John's J19), is approved by no device and approves none; a rekey is not open to it.
- C6.5: `platform` gains `web`; `key_storage` `webcrypto`; `roster_guard` `none`; `roster_key_sha256` null for a web device; `build` for a web device `{"commit": <the bundle id, 64 hex>, "profile_expires_at": null}`; its `name` is the terminal's `--name`.
- C4.4 gains a row or a sentence: a web device has the `sig` key alone, a non-extractable WebCrypto key; the three roster calls answer its `sig` key `roster_required` and its `.roster` key id `unknown_key`.
- C4.6's table gains two rows: `platform: "web"` is accepted by a gateway in `loopback` mode alone, in either environment, and a native platform by one in `addresses` mode alone; `software_key_refused` and `simulator_refused` are not applied to `web`.
- C2.4: `build` is the commit, `dev`, or for a web device its bundle's id, 64 hex, with no `profile_expires`. C9.4 gains: a web device's report is judged by no approval and raises no `build-unapproved`; C10.1's `builds[]` lists no web device.
- C13: CC-79's line gains the body's rule and the device's one key; `- **CC-80.**`: the build's third form.

- [ ] **Step 6: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_web_pairing.py tests/test_pairing.py tests/test_builds.py tests/test_health.py tests/test_sync.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, every native pairing test unchanged.

- [ ] **Step 7: Commit**

```bash
git add gateway/agent_inbox/pairing.py gateway/agent_inbox/vocab.py gateway/agent_inbox/api/reads.py gateway/agent_inbox/builds.py gateway/agent_inbox/health.py gateway/tests/helpers.py gateway/tests/test_web_pairing.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the web device, paired by its origin with one key and named at the terminal" -m "$TRAILERS" -- <the same paths>
```

### Task 11: `agent-inbox pair` in the web mode, and its offer to revoke an older entry (5.2; 5.6 row 15; E8)

**Files:**
- Modify: `agent_inbox/cli.py` (`pair`'s help and docstring, `_pair`, `_show_link`), `tests/test_pairing.py` (`at_hera`: one keyword), the contracts (C6.1)
- Test: `tests/test_web_pairing.py`

**Interfaces:**
- Consumes: `server.pin_of` (Task 3); `PairTicket.urls`, `issue_pair_code(..., name=)` (Task 9); the web pairing and `pair_confirm_prompt` (Task 10).
- Produces, at the terminal, in `loopback` mode:
  - `--name` is the device's name: kept as `" ".join(sanitize(name).split())`. One that keeps nothing visible is refused before the factor: `--name must hold something visible`, exit 1. `--rekey` is refused before the factor: `a web device has no roster key: --rekey is the native app's`, exit 1.
  - The QR code is drawn of the first link, and then each link of `ticket.urls` is printed on its own line, in their order, flushed before the wait.
  - No TLS identity is made: the pin is `pin_of(cfg, now)`.
  - After `paired <id>`: for each other device of the roster that is `active`, of platform `web` and of the same name, oldest first, the question `Revoke the older <name> (<device id>, paired <its paired_at>)? [y/N] `; on `y` or `yes` it is revoked as the terminal revokes (`revoke_device(..., "terminal", ..., ha_iphone=...)`) and `revoked <id>` is printed; where it was the device `ha_iphone` names, stderr gains `<id> was ha_iphone in gateway.toml: notifications are off until that key names an active device`. Anything else, the end of input included, leaves it. The exit is 0 either way.
- Produces, in `tests/test_pairing.py`: `at_hera(..., slept=None, link="agentinbox://")`: the text a printed line must begin with to be the link the device opens.

- [ ] **Step 1: Write the failing tests**

`tests/test_web_pairing.py` gains (it imports `cli`'s names through `tests.test_pairing`: `FakeFactor`, `at_hera`, `qrencode_on_path`; and `load_config`, `ids`):

```python
PROD_TOML = ('listen = "loopback"\norigin = "https://inbox.vulcan.lan"\nweb_root = "/srv/inbox-web"\n'
             'forwarders = ["192.168.1.2"]\n')


def web_setup(tmp_path, text=PROD_TOML, env="prod"):
    (tmp_path / "gateway.toml").write_text(text)
    return open_store(tmp_path / "inbox.sqlite3"), load_config(env, state_dir=tmp_path)


def browser(db, cfg, scalar=1, origin=WEB_ORIGIN):
    """A browser that opens the link `agent-inbox pair` printed and posts its one new key (C6.2). It keeps the 202
    body as `accepted`."""
    def post(url, now):
        key = b64url(point_of(scalar))
        post.accepted = begin_pairing(db, cfg, web_body(url.partition("#")[2], key, origin), "pair:" + key, None, now)
    return post


def paired(tmp_path, monkeypatch, capsys, db, cfg, scalar, typed="y\n", name="Phone Safari"):
    device = browser(db, cfg, scalar)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", name], FakeFactor(True, True), typed,
                               device, link="https://")
    return device.accepted["device_id"], status, out, err


def test_pair_prints_the_web_link_on_its_own_line_and_asks_with_no_roster_key(tmp_path, monkeypatch, capsys):
    db, cfg = web_setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR[%s]\\n" "$*"')
    factor, device = FakeFactor(True, True), browser(db, cfg)
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["pair", "--name", "Phone  Safari"], factor, "y\n",
                               device, link="https://")
    url = out.splitlines()[1]
    code = url.partition("#")[2]
    shown = comparison_code_v2(code, SIG, WEB_ORIGIN)
    assert url == f"https://inbox.vulcan.lan/pair#{code}" and ids.NONCE.fullmatch(code)
    assert out.splitlines() == [
        f"QR[-t ANSIUTF8 -o - {url}]", url,
        f"Confirm on Phone Safari (web, no roster key): {shown[:3]} {shown[3:]} matches? [y/N] "
        f"paired {device.accepted['device_id']}"]
    assert (status, err, factor.reasons) == (0, "", ["Pair Phone Safari with the agent inbox"] * 2)
    assert roster(db)[0]["name"] == "Phone Safari" and not cfg.tls_dir.exists()


def test_a_fronted_development_gateway_prints_both_links_stagings_first(tmp_path, monkeypatch, capsys):
    db, cfg = web_setup(tmp_path, f'listen = "loopback"\norigin = "{STAGING}"\nforwarders = ["192.168.1.2"]\n', "dev")
    qrencode_on_path(tmp_path, monkeypatch, 'printf "QR[%s]\\n" "$*"')
    device = browser(db, cfg, origin="http://127.0.0.1:7444")          # the browser on hera opens the second link
    status, out, err = at_hera(tmp_path, monkeypatch, capsys, ["--env", "dev", "pair", "--name", "pw-0"],
                               FakeFactor(True, True), "y\n", device, link="http://127.0.0.1:7444/pair#")
    lines = out.splitlines()
    code = lines[1].partition("#")[2]
    shown = comparison_code_v2(code, SIG, "http://127.0.0.1:7444")
    assert lines == [f"QR[-t ANSIUTF8 -o - {STAGING}/pair#{code}]", f"{STAGING}/pair#{code}",
                     f"http://127.0.0.1:7444/pair#{code}",
                     f"Confirm on pw-0 (web, no roster key): {shown[:3]} {shown[3:]} matches? [y/N] "
                     f"paired {device.accepted['device_id']}"]
    assert (status, err) == (0, "")


def test_pair_offers_to_revoke_an_active_web_device_of_the_same_name(tmp_path, monkeypatch, capsys):
    db, cfg = web_setup(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    old, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 1)
    other, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 4, name="Mac Chrome")
    since = roster(db)[0]["paired_at"]
    new, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 5, typed="y\ny\n")
    assert (status, err) == (0, "")
    assert out.endswith(f"paired {new}\nRevoke the older Phone Safari ({old}, paired {since})? [y/N] revoked {old}\n")
    assert {d["device_id"]: d["state"] for d in roster(db)} == {old: "revoked", other: "active", new: "active"}
    # the end of input is a no; a revoked entry and another name are never offered
    newer, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 6)
    assert status == 0 and out.count("Revoke the older") == 1 and f"({new}, paired " in out
    assert {d["device_id"]: d["state"] for d in roster(db)}[new] == "active" and "revoked" not in out


def test_the_web_mode_refuses_a_rekey_and_a_name_with_nothing_visible_before_the_factor(tmp_path, monkeypatch, capsys):
    web_setup(tmp_path)
    for argv, line in ((["pair", "--name", "Phone", "--rekey", "7c1e2b9a40d3"],
                        "a web device has no roster key: --rekey is the native app's\n"),
                       (["pair", "--name", " \t "], "--name must hold something visible\n")):
        factor = FakeFactor()
        status, out, err = at_hera(tmp_path, monkeypatch, capsys, argv, factor, link="https://")
        assert (status, out, err, factor.reasons) == (1, "", line, [])
```

One test more, of the line for `ha_iphone`: a `gateway.toml` that names the first paired device as `ha_iphone` with the four other `ha_` keys in their forms (as `tests/test_pairing.py`'s `configured` writes them), then a second pairing of the same name answered `y` and `y`; its stderr is exactly `<old id> was ha_iphone in gateway.toml: notifications are off until that key names an active device` and a line break, and its stdout ends `revoked <old id>` and a line break. The implementer names it `test_revoking_the_older_entry_says_when_it_was_the_notifiers_device`.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_web_pairing.py tests/test_pairing.py -q`
Expected: FAIL: `at_hera` takes no `link`; then, with the keyword added, the link printed is `agentinbox://`.

- [ ] **Step 3: Implement** in `agent_inbox/cli.py`, as Produces says. `_show_link` becomes `_show_links(urls: tuple[str, ...])`; in `addresses` mode `pair` behaves as it does, line for line, its link `ticket.urls[0]`. `pair`'s help reads `pair a device, or with --rekey register an enrolled device's new roster key; in the web mode, pair a browser under --name`.

- [ ] **Step 4: Amend the contracts**: C6.1's **The web link** gains the terminal's side: the name kept with the code; both links of a fronted development gateway; the offer to revoke an active web device of the same name, its question word for word, and that it asks for no factor, as `agent-inbox revoke` asks for none.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_web_pairing.py tests/test_pairing.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, every test of `tests/test_pairing.py` unchanged in its body.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/cli.py gateway/tests/test_pairing.py gateway/tests/test_web_pairing.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: pair prints the web link, names the browser, and offers to revoke its older entry" -m "$TRAILERS" -- <the same paths>
```

### Task 12: `health.web` and `health.proxy`, and the gateway's commit from its environment (5.6 row 11; the packaging session's question)

**Files:**
- Modify: `agent_inbox/health.py` (`Health.snapshot`, `gateway_commit`), the contracts (C10.1, C13)
- Test: `tests/test_health.py`

**Interfaces:**
- Consumes: `Context.bundle` (Task 5), `Context.unforwarded` (Task 4), `Config.origin`, `Config.listen`.
- Produces: C10.1's snapshot gains two keys, last, in this order: `web`, null in `addresses` mode and `{"bundle": <the bundle's id, or null where the context has no bundle or the bundle no id>, "origin": <cfg.origin>}` in `loopback` mode; `proxy`, null in `addresses` mode, else `"no_forwarded_address"` while `ctx.unforwarded` and `"ok"` otherwise.
- Produces, for an install that is no git checkout (a nix store path, where `gateway.commit` is null today, `agent_inbox/health.py:99-106`): `health.COMMIT_ENV = "AGENT_INBOX_COMMIT"`; `gateway_commit() -> str | None`, still read once a process (`functools.cache`), is the variable's value where it is set and is exactly 40 lowercase hex characters (`ids.COMMIT`, whole), and otherwise what git says of the code's own directory, as today. A value that is set and is anything else, the empty text included, is ignored and logged once, as `health.commit_ignored` with no field: the value is never logged. Both modes and both environments read it.

- [ ] **Step 1: Write the failing tests**

`tests/test_health.py` gains (it imports `as_loopback`, `BUNDLE_ID`, `WEB_ORIGIN` and `build_app`):

```python
def test_the_snapshot_names_the_web_bundle_its_origin_and_the_proxys_state(tmp_path):
    ctx = as_loopback(make_ctx(tmp_path / "web"))
    assert Health(ctx).snapshot(T0)["web"] == {"bundle": None, "origin": WEB_ORIGIN}     # before the app is built
    build_app(ctx)
    snap = Health(ctx).snapshot(T0)
    assert list(snap)[-2:] == ["web", "proxy"]
    assert (snap["web"], snap["proxy"]) == ({"bundle": BUNDLE_ID, "origin": WEB_ORIGIN}, "ok")
    ctx.unforwarded = True
    assert Health(ctx).snapshot(T0)["proxy"] == "no_forwarded_address"
    dev = as_loopback(make_ctx(tmp_path / "dev", "dev"))
    (dev.cfg.web_root / "build.json").unlink()
    build_app(dev)
    assert Health(dev).snapshot(T0)["web"] == {"bundle": None, "origin": "http://127.0.0.1:7444"}
    native = Health(make_ctx(tmp_path / "native")).snapshot(T0)
    assert (native["web"], native["proxy"]) == (None, None)
```

`tests/test_health.py` gains too (`gateway_commit` is imported there already; it needs `json`, `logging` and `re`; the cache is cleared before each read and after the last, so that no other test meets a value of this one's):

```python
def test_the_gateways_commit_is_its_environments_when_that_is_40_hex_and_gits_otherwise(monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    def read(value):
        if value is None:
            monkeypatch.delenv("AGENT_INBOX_COMMIT", raising=False)
        else:
            monkeypatch.setenv("AGENT_INBOX_COMMIT", value)
        gateway_commit.cache_clear()
        return gateway_commit()
    def ignored():
        events = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
        return [e for e in events if e["event"] == "health.commit_ignored"]
    try:
        from_git = read(None)                                     # unset: git's answer, as today (None off a checkout)
        assert from_git is None or re.fullmatch("[0-9a-f]{40}", from_git)
        assert read("0123456789abcdef0123456789abcdef01234567") == "0123456789abcdef0123456789abcdef01234567"
        assert ignored() == []
        for n, bad in enumerate(("", "dev", "0123456789ABCDEF0123456789ABCDEF01234567", "a" * 39, "a" * 41,
                                 "a" * 40 + "\n", " " + "a" * 40), 1):
            assert read(bad) == from_git, repr(bad)               # malformed: ignored, and git's answer stands
            assert len(ignored()) == n and set(ignored()[-1]) == {"at", "event"}     # once a read, the value never
        assert gateway_commit() == from_git and len(ignored()) == 7                  # cached: no second line
    finally:
        monkeypatch.delenv("AGENT_INBOX_COMMIT", raising=False)
        gateway_commit.cache_clear()
```

Two existing tests change because the snapshot gained two keys, and for no other reason: `test_snapshot_shape`'s set and `test_the_snapshot_emits_every_key_of_c10_1_with_null_where_nothing_is_known_yet`'s list each gain `"web"` and `"proxy"`, last, and the second asserts beside its other values `(snap["web"], snap["proxy"]) == (None, None)`.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_health.py -q`
Expected: FAIL: `KeyError: 'web'`, the two amended tests on the keys, and the commit's test where it reads the 40 hex from the environment and gets git's answer.

- [ ] **Step 3: Implement** the two keys in `Health.snapshot`, whose docstring names them; and `gateway_commit` as Produces says, the variable read before git is asked, so that an install with the variable set runs no git at all.

- [ ] **Step 4: Amend the contracts**: C10.1's one `json` block gains, last, `"web": {"bundle": "<64 hex>", "origin": "https://inbox.vulcan.lan"}` and `"proxy": "ok"`, amended in place; its table gains the two rows with the values of Produces, the sentence that a page learns of an update from a `web.bundle` that is not its own (the design's 9.3), and that `notifier.push` is another plan's; and the row of `gateway.commit` gains the sentence: the commit is the environment variable `AGENT_INBOX_COMMIT` where it is set and is exactly 40 lowercase hex characters, which a packaged gateway's unit sets, and otherwise the commit that the code's own directory is checked out at, null where git cannot tell; a value set and out of that form is ignored and logged once. C13 gains `- **CC-81.**`, which names the variable too.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_health.py tests/test_copycaps.py tests/test_sync.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS. `tests/test_copycaps.py` reads C10.1's block by position and passes unchanged.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/health.py gateway/tests/test_health.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: health names the web bundle, its origin, the proxy's state, and its commit from the environment" -m "$TRAILERS" -- <the same paths>
```

### Task 13: Home Assistant's calls on the one listener, H2 by the client's address (5.6 row 12; E19)

**Files:**
- Modify: `agent_inbox/api/app.py` (`_caps`), `agent_inbox/api/ha.py` (`check_source`, the module docstring's H0 and H2), `agent_inbox/devfleet/fakeha.py` (`_post`, the module docstring), the contracts (CC-1, C7.3, C7.6, C4.6, C13)
- Test: `tests/test_ha_intake.py`, `tests/test_fakeha.py`

**Interfaces:**
- Consumes: `client_of` (Task 4), `listener_of`'s `loopback` (Task 3), `as_loopback`, `FORWARDER` (Task 2), `proxy.FORWARDED`.
- Produces:
  - `_caps`: `/v1/ha/*` is `not_found` with no configuration for the notifier, in either mode, and in `addresses` mode through any listener but the LAN's, as today; in `loopback` mode the one listener serves it.
  - `ha.check_source`: H2 compares `ha_host` with `client_of(request)`, which in `addresses` mode is the peer's address, as today.
  - `fakeha._post`: in `loopback` mode it posts to `http://127.0.0.1:<port><path>` with no TLS and reads no `ca.pem`; in `addresses` mode as today.

- [ ] **Step 1: Write the failing tests**

`tests/test_ha_intake.py` gains (it imports `logging`, `as_loopback`, `FORWARDER` and `agent_inbox.proxy.FORWARDED`):

```python
def test_in_the_loopback_mode_h2_reads_the_clients_address_and_no_forged_list_passes(tmp_path):   # Review Focus 2
    ctx, posts, item, button = intake(tmp_path, host="192.168.1.9")          # Home Assistant's host, as Vulcan sees it
    as_loopback(ctx, forwarders=(FORWARDER,))
    def by(chain):
        return {SECRET_HEADER: HA_SECRET, FORWARDED: chain}
    async def go():
        async with client_for(build_app(ctx)) as c:
            for chain in (f"192.168.1.77, {FORWARDER}",                      # another LAN machine, through Vulcan
                          f"192.168.1.9, {FORWARDER}, 192.168.1.77"):        # a peer of hera's route, forging the list
                assert await code_of(tap(c, button, headers=by(chain))) == (403, "ha_source", False)
            reply = await tap(c, button, headers=by(f"192.168.1.9, {FORWARDER}"))
            assert reply.status == 202                                       # two strikes are no trip (C7.7)
    run(go())


def test_in_the_loopback_mode_the_intake_is_served_on_the_one_listener_and_404_only_with_no_configuration(tmp_path,
                                                                                                         caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    async def go(ctx, secret=HA_SECRET):
        async with client_for(build_app(ctx)) as c:
            reply = await c.post("/v1/ha/answer", data=b"\xff not json", headers={SECRET_HEADER: secret})
            return reply.status, (await reply.json())["error"]["code"]
    ctx, _ = ha_ctx(tmp_path / "ha")                 # development, reached directly: the peer is 127.0.0.1, its ha_host
    as_loopback(ctx)
    assert run(go(ctx)) == (400, "malformed")                                # its checks begin
    assert run(go(ctx, "wrong")) == (401, "ha_secret")
    refused = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
    assert [e["listener"] for e in refused if e["event"] == "ha.refused"] == ["loopback"]
    assert run(go(as_loopback(make_ctx(tmp_path / "plain")))) == (404, "not_found")
```

`tests/test_fakeha.py` gains (it imports `dataclasses` and `aiohttp.test_utils.TestServer`):

```python
def test_in_the_loopback_mode_the_fake_posts_plain_http_to_the_loopback_listener(tmp_path):
    cfg = dev(tmp_path)
    fakeha.prepare(cfg)
    gateway = Gateway(200, {})
    async def go():
        async with TestServer(gateway.app()) as served:                      # plain HTTP on 127.0.0.1, a free port
            loop = dataclasses.replace(cfg, listen="loopback", port=served.port)
            return await fakeha.report(loop, "notify_failed")
    assert run(go()) == 200
    assert [posted[0] for posted in gateway.posted] == ["/v1/ha/report"] and not cfg.tls_dir.exists()
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_intake.py tests/test_fakeha.py -q -k loopback`
Expected: FAIL: the intake answers 404 in `loopback` mode, and the fake refuses for want of `ca.pem`.

- [ ] **Step 3: Implement** the three changes of Produces. `ha.py`'s docstring: H0 "through any listener but the LAN's, or in the web mode with no configuration"; H2 "the client's address (`api.app.client_of`)", with the design's plain statement that behind a loopback listener H2 stops other machines of the LAN and no longer a process on hera, which H1 still stops.

- [ ] **Step 4: Amend the contracts**

- CC-1 gains: in `loopback` mode `/v1/ha/*` is served on the one listener, and answers 404 only while the notifier has no configuration.
- C7.3: the call's address (in `loopback` mode Home Assistant calls `https://<origin's host>/v1/ha/answer`, verified against John's root, through the two hops); the order's H2 reads "the client's address (C0.7)"; the sentence on what H2 stops in each mode. No `json` block is added.
- C7.6: `ha_host`'s row: in `loopback` mode, Home Assistant's address as Vulcan's nginx sees it, the address the vhost's `/v1/ha/` location allows.
- C4.6, the development fleet's Home Assistant: in `loopback` mode `dev-fleet tap` and the fake's reports post to `http://127.0.0.1:<port>`, and verify no certificate.
- C13 gains `- **CC-82.**`.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_ha_intake.py tests/test_fakeha.py tests/test_e2e_ha.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS, `test_with_no_configuration_or_through_wireguard_it_is_404_before_the_body_is_read` unchanged.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/api/app.py gateway/agent_inbox/api/ha.py gateway/agent_inbox/devfleet/fakeha.py gateway/tests/test_ha_intake.py gateway/tests/test_fakeha.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: Home Assistant's calls on the loopback listener, their source read from the forwarded address" -m "$TRAILERS" -- <the same paths>
```

### Task 14: The read by tag (5.6 row 17; D14, E27)

**Files:**
- Modify: `agent_inbox/store.py` (new `item_by_tag`), `agent_inbox/api/reads.py` (the `items` handler, the module docstring), the contracts (C3.1's table, C3.2, C13)
- Test: `tests/test_reads.py`

**Interfaces:**
- Consumes: `ids.TAG`, `model.snapshot`, `model.summary_tag`, `ReadPacer.take_item_read`.
- Produces:
  - `store.item_by_tag(db: sqlite3.Connection, tag: str) -> dict | None`: the item whole that the store holds under `tag`, in any state, or None.
  - `GET /v1/items?tag=<16 hex>`: `{"item": Item}`, the snapshot form (`model.snapshot`): `context` null and a Positron item's text set withheld. The query names exactly one of `state`, `ids` and `tag`; a `tag` given twice, given beside either of the others, or not 16 lowercase hex is 400 `malformed` and spends no read; then one item read is spent (C3.2's budget), 429 `rate_limited` beyond it; then a tag that is no stored item's is 404 `unknown_tag`. Both modes serve it.

- [ ] **Step 1: Write the failing tests**

`tests/test_reads.py` gains (it imports `summary_tag` from `agent_inbox.model`):

```python
UNKNOWN_TAG = {"code": "unknown_tag", "reason": "No item for that notification.", "args": {}, "retry_after_s": None}


def test_a_tag_finds_its_item_in_any_state_as_a_snapshot_and_never_a_positron_items_words(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    stored = keep(ctx, item(1), closed(2), item(3, positron=True, options=[option("1", "Ship it")]))
    async def go():
        async with client_for(build_app(ctx)) as c:
            for made in stored:
                body = await (await get(c, d, "/v1/items", "tag=" + made["tag"])).json()
                assert body == {"item": snapshot(get_item(ctx.db, made["id"]))}, made["id"]
            assert body["item"]["withheld"] is True and body["item"]["options"] is None      # E27: the snapshot form
            assert body["item"]["context"] is None and "Ship build 3?" not in json.dumps(body)
            for tag in ("0" * 16, summary_tag(ctx.tag_key)):                                 # no item's; the summary's
                assert await refusal(await get(c, d, "/v1/items", "tag=" + tag)) == (404, UNKNOWN_TAG)
    run(go())


@pytest.mark.parametrize("query", [
    "tag=", "tag=0123456789abcde", "tag=0123456789abcdef0", "tag=0123456789ABCDEF", "tag=qna:000000000001",
    "tag=0123456789abcdef&tag=0123456789abcdef", "tag=0123456789abcdef&state=open",
    "tag=0123456789abcdef&ids=qna:000000000001"])
def test_a_tag_out_of_form_or_beside_state_or_ids_is_malformed(tmp_path, query):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await refusal(await get(c, d, "/v1/items", query)) == (400, MALFORMED)
    run(go())


def test_a_read_by_tag_spends_an_item_read_and_a_malformed_one_none(tmp_path):
    ctx = make_ctx(tmp_path); d = enrol(ctx)
    (made,) = keep(ctx, item(1))
    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await refusal(await get(c, d, "/v1/items", "tag=x")))[0] == 400
            for _ in range(29):
                assert (await get(c, d, "/v1/items", "tag=" + made["tag"])).status == 200
            assert (await get(c, d, "/v1/items", "tag=" + "0" * 16)).status == 404           # the 30th: it spent one
            r = await get(c, d, "/v1/items", "state=open")
            assert (r.status, (await r.json())["error"]["code"]) == (429, "rate_limited")    # the item reads' budget
    run(go())
```

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_reads.py -q -k tag`
Expected: FAIL: a query with `tag` alone is 400 `malformed` today.

- [ ] **Step 3: Implement** `store.item_by_tag` (one lookup on the unique column `items.tag`) and the handler's third form, in the order Produces gives. `test_an_items_query_that_names_neither_both_one_twice_or_more_than_50_ids_is_malformed` passes unchanged.

- [ ] **Step 4: Amend the contracts**: C3.1's table gains the row `GET /v1/items?tag=`, key `sig`, success 200. C3.2 gains its bullet after `?ids=`: the form, the snapshot form and why (the calls that return a Positron session's words stay C1.6's six), 404 `unknown_tag` for a tag that is no stored item's, the summary's among them, 400 `malformed` as Produces says; and "the three item reads" of the paced reads becomes four. C13 gains `- **CC-84.**` (CC-83 is Task 15's).

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_reads.py tests/test_store.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/store.py gateway/agent_inbox/api/reads.py gateway/tests/test_reads.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the signed read of an item by its tag" -m "$TRAILERS" -- <the same paths>
```

### Task 15: `agent-inbox breaker reset`, at the terminal under the factor (5.6 row 15; E10)

**Files:**
- Modify: `agent_inbox/cli.py` (new command), `agent_inbox/limits.py` (`Switches.__init__`, `Switches.breaker`), the contracts (C3.6, C13)
- Test: `tests/test_limits.py`

**Interfaces:**
- Consumes: `Switches.reset_breaker(now, by="terminal")`, which takes the terminal already; `factor_for`, `_record_factor_mismatch`; `vocab.REFUSALS["breaker_not_tripped"]`.
- Produces:
  - `agent-inbox breaker reset`, no arguments, both modes. In this order: a breaker that is not tripped prints `The breaker is not tripped.` on stderr and exits 1, the factor not asked; hera's factor, with the reason `Reset the agent inbox's breaker`, and without it `hera's factor was not given: the breaker stays tripped` on stderr, exit 1; then the reset, recorded as `breaker` with `tripped` false, `by` `terminal`, `verdict` `accepted` and no signature, and `breaker reset: tripped since <since> for <cause>` on stdout, exit 0. It needs no gateway serving.
  - `Switches.breaker()` follows a reset made by another process: where it last read the breaker tripped and now reads it clear, the counts behind a trip start again, as `reset_breaker` starts them in its own process. Every write's check and every health snapshot reads the breaker, so a serving gateway follows the terminal's reset before its next typed operation is counted.

- [ ] **Step 1: Write the failing tests**

`tests/test_limits.py` gains (it imports `cli`, `main`, `load_config`, `open_store`, `closing`, and `FakeFactor` from `tests.test_pairing`):

```python
def native_cfg(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "127.0.0.1"\nwg = "10.6.0.1"\n')
    return load_config("prod", state_dir=tmp_path)


def test_breaker_reset_at_the_terminal_takes_the_factor_and_is_recorded_as_the_terminals(tmp_path, monkeypatch, capsys):
    cfg = native_cfg(tmp_path)
    with closing(open_store(cfg.store_path, "prod")) as db:
        switches = Switches(db, cfg)
        for _ in range(3):
            switches.note_ha_refusal(T0)                                  # the trip that only the terminal now clears
    factor = FakeFactor(False, True)
    monkeypatch.setattr(cli, "factor_for", lambda cfg, on_mismatch=None: factor)
    argv = ["--state-dir", str(tmp_path), "breaker", "reset"]
    assert main(argv) == 1
    assert capsys.readouterr() == ("", "hera's factor was not given: the breaker stays tripped\n")
    assert main(argv) == 0
    assert capsys.readouterr() == (f"breaker reset: tripped since {ts(T0)} for ha-refused\n", "")
    assert main(argv) == 1                                                # clear already: the factor is not asked
    assert capsys.readouterr() == ("", "The breaker is not tripped.\n")
    assert factor.reasons == ["Reset the agent inbox's breaker"] * 2
    with closing(open_store(cfg.store_path, "prod")) as db:
        row = db.execute("SELECT body FROM audit WHERE op = 'breaker' ORDER BY seq DESC").fetchone()
        last = json.loads(row["body"])
        assert (last["tripped"], last["by"], last["verdict"]) == (False, "terminal", "accepted") and "keyid" not in last
        assert Switches(db, cfg).breaker() == {"tripped": False, "since": None, "cause": None}


def test_a_reset_made_by_another_process_starts_the_gateways_counts_again(tmp_path, store):
    cfg = native_cfg(tmp_path)
    gateway = Switches(store, cfg)
    for i in range(31):                                                   # 31 devices, one typed operation each
        gateway.take_typed(f"{i:012x}", False, T0)
    assert gateway.breaker()["tripped"]
    with closing(open_store(cfg.store_path)) as terminal:                 # the terminal's own connection and switches
        Switches(terminal, cfg).reset_breaker(T0 + 1, by="terminal")
    assert not gateway.breaker()["tripped"]
    gateway.take_typed("7c1e2b9a40d3", False, T0 + 2)
    assert not gateway.breaker()["tripped"]                               # the 31 behind the trip are forgotten
```

Where `tests/test_limits.py` names its three strikes or its time otherwise (`trip_by_roster`, its own `T0`), the implementer uses its names and keeps the values asserted.

- [ ] **Step 2: Run them to see them fail**

Run: `.venv/bin/python -m pytest -W error tests/test_limits.py -q -k "terminal or another_process"`
Expected: FAIL: argparse exits 2 on `breaker`, and the second test trips again at its last operation.

- [ ] **Step 3: Implement** the command, registered as `@command("breaker reset", "clear the tripped breaker at hera, after hera's factor")`, its store opened and closed as `pair`'s is and its factor made as `pair`'s is; and the follow in `Switches.breaker()`. The kill switch is not touched.

- [ ] **Step 4: Amend the contracts**: C3.6 gains, after `POST /v1/breaker/reset`: at the terminal, `agent-inbox breaker reset`, after hera's factor, is the reset that a web device's gateway has, since a web device has no roster key (the design's 16.3, item 1); its record's `by` is `terminal`; the serving gateway follows it at its next read of the breaker. C13 gains `- **CC-83.**`.

- [ ] **Step 5: Run them to see them pass**

Run: `.venv/bin/python -m pytest -W error tests/test_limits.py tests/test_foundation.py -q && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add gateway/agent_inbox/cli.py gateway/agent_inbox/limits.py gateway/tests/test_limits.py docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md
git commit -S -m "gateway: the breaker reset at the terminal, under hera's factor" -m "$TRAILERS" -- <the same paths>
```

### Task 16: A browser paired with the development gateway with no one at the terminal (the design's 4 and 11)

**Files:**
- Create: `tests/test_web_e2e.py`
- Modify: nothing, unless the test finds a fault in what Tasks 2 to 12 built; a fault is fixed in its own module and named in the result.

**Interfaces:**
- Consumes: everything Tasks 2 to 12 produce, through the two processes a Playwright fixture will run: `agent-inbox --env dev --state-dir <dir> serve` (here `server.serve` in the test's own loop, as `tests/test_server.py` runs the development gateway) and `agent-inbox --env dev --state-dir <dir> pair --name pw-0` (the wrapper, as a child process with pipes).
- Produces: the proof that section 11's method holds on the gateway's side, for the client's plan to build its fixture on: a `gateway.toml` of `listen = "loopback"` with a port found free and a `web_root`; `pair --name` printing `http://127.0.0.1:<port>/pair#<code>` on a line of its own; the six digits of the 202 the same as the prompt's; `y` read from standard input; `paired <device id>`; and a sync that then succeeds. The fixture fleet's commands need no change for the web mode: `devfleet/fleet.py` reads neither `lan`, `port` nor the TLS directory, and the fake Home Assistant's posts were Task 13's.

This task changes no code under test. The red step's place is taken by running the new test against the worktree as Task 15 left it: it must pass at once, and Step 2 says what a failure means.

- [ ] **Step 1: Write the test**

`tests/test_web_e2e.py`:

```python
"""Section 11 of the web app's design, "Pairing a browser profile with no one at the terminal", on the gateway's side:
the development gateway in the loopback mode on a free port and a temporary state directory, `agent-inbox pair` as a
child process, and the browser's three calls made as a browser makes them, over plain HTTP on 127.0.0.1."""
import asyncio
import json
import os
import signal
import socket
import time
from asyncio.subprocess import PIPE
from pathlib import Path

import aiohttp
import pytest
from yarl import URL

from agent_inbox import server
from agent_inbox.config import load_config
from agent_inbox.ids import new_token
from agent_inbox.pairing import comparison_code_v2
from tests.helpers import BUNDLE_ID, b64url, point_of, run, sign_headers, web_bundle

GATEWAY = Path(__file__).resolve().parents[1]
KEY = b64url(point_of(1))                      # C12's test key, scalar 1: the browser's one key
SYNC = "after=0&limit=500&audit_after=0&build=" + BUNDLE_ID
WAIT_S = 30


def free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def signing(method, path, query, body, keyid):
    return sign_headers(method, path, query, body, keyid, 1, int(time.time()), new_token())


@pytest.mark.skipif(not (GATEWAY / ".venv/bin/python").exists(), reason="the wrapper runs the venv's interpreter")
def test_a_browser_is_paired_with_the_development_gateway_with_no_one_at_the_terminal(tmp_path):
    port = free_port()
    (tmp_path / "gateway.toml").write_text(
        f'listen = "loopback"\nport = {port}\nweb_root = "{web_bundle(tmp_path / "dist")}"\n'
        f'conductor_dir = "{tmp_path / "conductor"}"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    base = f"http://127.0.0.1:{port}"
    argv = [str(GATEWAY / "bin" / "agent-inbox"), "--env", "dev", "--state-dir", str(tmp_path), "pair", "--name",
            "pw-0"]

    async def get(http, target, keyid=None):
        path, _, query = target.partition("?")
        headers = {} if keyid is None else signing("GET", path, query, b"", keyid)
        async with http.get(URL(base + target, encoded=True), headers=headers) as r:
            return r.status, r.headers, await r.read()

    async def browser():
        async with aiohttp.ClientSession() as http, asyncio.timeout(WAIT_S):
            while True:                                    # until the gateway listens, as `tests.helpers.until` waits
                try:
                    status, headers, _ = await get(http, "/pair")
                    break
                except aiohttp.ClientError:
                    await asyncio.sleep(0.05)
            assert status == 200 and "trusted-types inbox" in headers["Content-Security-Policy"]
            assert "Strict-Transport-Security" not in headers          # an http origin, reached directly
            pair = await asyncio.create_subprocess_exec(*argv, stdin=PIPE, stdout=PIPE, stderr=PIPE)
            try:
                link = ""
                while "/pair#" not in link:                # a QR code, where qrencode is there, comes before the link
                    line = await pair.stdout.readline()
                    assert line, (await pair.stderr.read()).decode()
                    link = line.decode().rstrip("\n")
                code = link.partition("#")[2]
                assert link == f"{base}/pair#{code}"
                body = json.dumps({"code": code, "name": None, "platform": "web", "key_storage": "webcrypto",
                                   "roster_guard": "none", "sig_key": KEY, "roster_key": None, "origin": base,
                                   "build": {"commit": BUNDLE_ID, "profile_expires_at": None}, "rekey": None}).encode()
                async with http.post(base + "/v1/pair", data=body,
                                     headers=signing("POST", "/v1/pair", "", body, "pair:" + KEY)) as r:
                    accepted = await r.json()
                    assert r.status == 202
                device, shown = accepted["device_id"], accepted["comparison_code"]
                assert shown == comparison_code_v2(code, KEY, base)                    # what the page computes itself
                prompt = (await pair.stdout.readuntil(b"[y/N] ")).decode()
                assert prompt == f"Confirm on pw-0 (web, no roster key): {shown[:3]} {shown[3:]} matches? [y/N] "
                status, _, raw = await get(http, "/v1/sync?" + SYNC, device + ".sig")
                assert (status, json.loads(raw)["error"]["code"]) == (403, "device_pending")
                out, _ = await pair.communicate(b"y\n")
                assert (pair.returncode, out.decode()) == (0, f"paired {device}\n")
                status, headers, raw = await get(http, "/v1/sync?" + SYNC, device + ".sig")
                health = json.loads(raw)["health"]
                assert status == 200 and headers["Cache-Control"] == "no-store"
                assert (health["web"], health["proxy"]) == ({"bundle": BUNDLE_ID, "origin": base}, "ok")
            finally:
                if pair.returncode is None:
                    pair.kill()
                    await pair.wait()

    async def probe():
        try:
            await browser()
        finally:
            if signal.getsignal(signal.SIGTERM) not in (signal.SIG_DFL, None):         # still serving: stop it
                os.kill(os.getpid(), signal.SIGTERM)

    async def main():
        probing = asyncio.create_task(probe())
        await server.serve(cfg)                                                       # until the probe's SIGTERM
        probing.result()

    run(main())
    assert not (tmp_path / "tls").exists() and not (tmp_path / "conductor").exists()
```

- [ ] **Step 2: Run it**

Run: `.venv/bin/python -m pytest -W error tests/test_web_e2e.py -q`
Expected: PASS. A failure is a fault of an earlier task's code or of this body. The implementer reads which: a body that does not meet the code is corrected under Conventions; a fault of the code is fixed in its module with a unit test beside that module's own, and both are named in the result. The test is not weakened to pass: its five facts, the link's line, the two equal codes, `y` from standard input, `paired`, and the sync, are what the client's fixture stands on.

- [ ] **Step 3: Run the whole suite**

Run: `.venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add gateway/tests/test_web_e2e.py
git commit -S -m "gateway: a browser paired with the development gateway with no one at the terminal, end to end" -m "$TRAILERS" -- gateway/tests/test_web_e2e.py
```

### Task 17: The README's "The web mode"

**Files:**
- Modify: `gateway/README.md`

**Interfaces:**
- Consumes: the behaviour of Tasks 2 to 16, as built; where the built behaviour differs from this plan's words, the README says what was built.
- Produces: the runbook text that John and a build session read. No code and no contract text.

The red step's place is taken by Step 1's check.

- [ ] **Step 1: Write the check and see it fail**

```sh
cd /Users/johnw/Products/agent-inbox-web-gw
grep -c '^## The web mode$' gateway/README.md
for word in '`listen`' '`origin`' '`web_root`' '`forwarders`' 'breaker reset' 'proxy.no_forwarded_address' 'X-Forwarded-For' 'AGENT_INBOX_COMMIT'; do
  grep -qF -- "$word" gateway/README.md || echo "missing: $word"
done
git diff -U0 -- gateway/README.md | grep '^+' | LC_ALL=C grep -nP '[^\x00-\x7F]' && echo "non-ASCII in an added line"
git diff -U0 -- gateway/README.md | grep '^+' | grep -nE '[0-9]{1,3}(\.[0-9]{1,3}){3}' | grep -v '127\.0\.0\.1' && echo "an address in an added line"
```

Expected now: `0` and eight `missing:` lines. Expected after Step 2: `1` and nothing else.

- [ ] **Step 2: Write the text**

- **"State and `gateway.toml`"**: the table gains the four rows, `listen` (`"addresses"`; the two modes in a line each), `origin`, `web_root`, `forwarders`, each with its default in production and in development and its form, as Task 2 built them; the `lan`, `wg` row says they are required in `addresses` mode and neither required nor read in `loopback` mode; the sentence on refused keys says that the three web keys stand only with `listen = "loopback"`. A third example file follows the two there, production's in the web mode, with `<the bundle's store path>` and `<Vulcan's address as hera sees it>` as placeholders and no address written.
- **A new section `## The web mode`**, after "Serving", with these parts in this order:
  1. What it is, in one paragraph: one plain listener on hera's loopback, behind hera's nginx and Vulcan's; the page and the API under one origin; `addresses` stays the default until the native app's archive; a gateway serves one mode.
  2. **The listener**: what `serve` binds and logs (`server.listening` with `loopback`), that no `tls/` directory is made, and the check `lsof -nP -iTCP:<port> -sTCP:LISTEN`, which lists 127.0.0.1 alone.
  3. **The bundle**: `web_root`'s files, the types served, production's refusal to start without a whole bundle (`server.failed` in the log), development's lookup at each request, and that no path outside the thirteen routes is served unsigned.
  4. **What the two proxies must preserve**: the design's section 4 table as a checklist a person runs after the two nginx entries are switched in, with the two request documents named by their paths under `docs/requests/`; the client's address rule in two sentences, and what `proxy.no_forwarded_address` in `gateway.log` and `proxy` in health mean.
  5. **Pairing a browser**: `agent-inbox pair --name "Phone Safari"`, the link, the question `Confirm on Phone Safari (web, no roster key): NNN NNN matches? [y/N]`, the factor again, `paired <device id>`; the offer to revoke an older entry of the same name and its line for `ha_iphone`; that approval and revocation are the terminal's alone, and that `agent-inbox revoke` ends a revoked browser's stream within 15 s.
  6. **The breaker**: `agent-inbox breaker reset`, its three outcomes word for word.
  7. **Limits**: 300 unsigned or signed requests a minute for each client address with bursts of 60, and 600 signed requests a minute for each device with bursts of 120.
  8. **The commit in health**: `AGENT_INBOX_COMMIT`, 40 lowercase hex, which the packaged gateway's unit sets, since a store path is no git checkout; `health.commit_ignored` in `gateway.log` for a value out of that form; unset, the checkout's own commit as before.
- **"The development gateway"** gains a part **The web mode in development**: the file `listen = "loopback"`; `http://127.0.0.1:7444` as the page's origin, which a browser on hera opens directly; `web_root` defaulting to the checkout's `web/dist`, looked up at each request, so that a rebuild shows at the next reload; pairing with no factor, the link on its own line; `origin` and `forwarders` once staging fronts it, and both links printed, staging's first; a second development gateway for the Simulator, with a `--state-dir` and a port of its own and `listen = "addresses"`; `dev-fleet tap` posting over plain HTTP in this mode; and the headless method, by reference to `tests/test_web_e2e.py`, in five lines: the temporary state directory, the free port, `serve`, `pair --name` with pipes, `y`.

- [ ] **Step 3: Run Step 1's check again, and the suite**

Run: Step 1's commands, then `cd gateway && .venv/bin/python -m pytest -W error -q -m 'not hera'`
Expected: as Step 1 says for "after Step 2"; PASS.

- [ ] **Step 4: Commit**

```bash
git add gateway/README.md
git commit -S -m "docs: the gateway's README on the web mode" -m "$TRAILERS" -- gateway/README.md
```

## Decisions this plan makes where the design leaves a choice

Each is the planner's, for the coordinator to confirm or reverse; reversing one changes the task named and no other.

1. **One mode, one kind of device.** A gateway in `loopback` mode takes `web` pairings alone, and one in `addresses` mode native ones alone, each refusing the other with 400 `malformed` (Task 10). The design says that one gateway serves one mode and that production starts with web devices only, and does not say what the other body is answered. A native device has no way in to a loopback gateway (no TLS listener, no pin for code v1), and no origin is accepted in `addresses` mode.
2. **Everything of the web mode is behind `listen`**: static routes, headers, the forwarded address and the device limit exist in `loopback` mode alone (Tasks 4 to 7), so that the native reference answers byte for byte as it does. Two things reach both modes, by addition: `GET /v1/items?tag=` and the health snapshot's two keys, null in `addresses` mode.
3. **`health.proxy` reads `no_forwarded_address` from the first such request until the next start** (Task 4, Task 12): the design says "logged once ... and shows in health", and a state that cleared at the next forwarded request would flap.
4. **The header's entries are read as addresses, and one that is none makes the client the peer** (Task 4). hera's nginx always appends a real address, so only a process on hera can produce such a header, and it is a loopback peer already.
5. **The address buckets are bounded** (Task 4): a bucket that is full again is dropped once there are 1,024, which changes no limit. The design keeps the numbers and does not speak of memory; behind a proxy the addresses are no longer the home network's few.
6. **The three web keys in `addresses` mode are refused**, not ignored (Task 2), as a half-written notifier configuration is: an `origin` with `listen` forgotten would otherwise serve TLS on the LAN and no page.
7. **`forwarders` is at most four IPv4 addresses**, and required non-empty in production (Task 2).
8. **A tag in a page's path and a file's name are held by the route's own pattern** (Task 5), so `/item/<anything else>` is no static route and answers 401 as any unrouted path. The page never makes such a link: the gateway issues every tag.
9. **Unhashed files are `no-cache`**, icons, the manifest, `build.json` and `sw.js` with the index (Task 5); the design names the index, the assets and `/v1/` alone.
10. **A static route takes GET alone**, no HEAD (Task 5), as the API's GETs take none.
11. **A web device's `build` keeps the two keys of C6.5**, `commit` holding the bundle's id and `profile_expires_at` null (Task 10), so that the roster has one shape; and a web device has no row in `health.builds[]` (Corrections 7).
12. **A web device's `roster_key_sha256` is null and its `roster_guard` `none`** in C6.5 (Task 10).
13. **A code issued without a name pairs no web device**: `pair_code_invalid` (Task 10). The terminal always gives one in `loopback` mode.
14. **`pair --rekey` is refused in the web mode**, before the factor (Task 11).
15. **E8's offer** compares names as the terminal keeps them, asks about each active web device of that name, oldest first, takes no factor, and says on stderr when the entry revoked was `ha_iphone` (Task 11).
16. **The terminal's reset is followed by the serving gateway at its next read of the breaker** (Task 15): without it, the 31 operations behind a rate trip would trip the breaker again at the next one.
17. **The request documents ask the blackbox target to take a 502 as up** (Task 1), since staging answers 502 whenever no build session runs its gateway.
18. **`AGENT_INBOX_COMMIT` is read once a process, before git, in both modes** (Task 12; the coordinator's addition for the packaging session). The malformed value is logged by an event with no field, `health.commit_ignored`, so that nothing of the environment reaches the log.
19. **No `Server` header in the web mode** (Task 6; the coordinator's ruling on what this plan first left open): aiohttp's own names Python's and aiohttp's versions, and the hook removes it from every response the app prepares. aiohttp's bare 400 for a request that is not HTTP (Corrections 1) is outside the hook and keeps it.
20. **CC-76 to CC-84 and C0.7 are this plan's**: CC-76 the listener mode and its keys; CC-77 the client's address and the two limits; CC-78 the static routes and the headers; CC-79 the `web` device, its link and comparison code v2; CC-80 the build's third form; CC-81 `health.web`, `health.proxy` and the commit's variable; CC-82 the intake in the web mode; CC-83 the terminal's breaker reset; CC-84 the read by tag.

## What stays open

- **Whether a loopback address is a secure context in both engines** is spike S1's. If it is not, the design's fallback is `http://localhost`: then `config.loopback_origin` and the development `origins` change in Task 2's code, in one place, and Task 9's loopback vector with them.
- **The Home Assistant path cannot be on in a loopback gateway** until the notifier's plan drops the platform rule of `ha_iphone` (5.6 row 13): Task 13's tests turn a context whose iPhone was enrolled natively.
- **A request that is not HTTP** is answered by aiohttp outside the app, with no header of 6.1 and with aiohttp's `Server` header (Corrections 1). Behind nginx it does not arrive; a process on hera can send one, and learns the two versions it can read from the venv anyway.
- **The two citations of Corrections 2** stand in the design uncorrected; this plan edits no file of the design.
- **Every test body here was written from reading and never run** (Conventions), but for Task 9's vector values.

## Self-review (the planner's, made against the design once the plan was whole)

- **Coverage.** 5.6 row 1: Task 2. Row 2: Task 3. Rows 3 and 4: Task 5. Row 5: Task 6. Row 6: Task 4. Row 7: Task 7. Row 8: Tasks 9, 10 and 11. Row 9: Task 8. Row 10: Task 10. Row 11: Task 12, less `notifier.push`, and with it the coordinator's addition, `AGENT_INBOX_COMMIT`. Row 12: Task 13. Row 15: Tasks 11 and 15. Row 17: Task 14. Section 4's development arrangement and E23: Tasks 2, 9, 11 and 16. Section 11's headless pairing: Task 16. 12.2: Task 5. 12.3's staging requests: Task 1. The README: Task 17. The contracts: C0.1 (Tasks 2, 3), C0.7 (Tasks 2, 4, 5, 6), C2.4 (Tasks 6, 10), C3.1 (Tasks 4, 5, 7, 14), C3.2 (Task 14), C3.6 (Task 15), C4.4 and C4.6 (Tasks 10, 13), C6.1 to C6.5 (Tasks 9, 10, 11), C7.3 and C7.6 (Task 13), C9.4 (Task 10), C10.1 (Task 12), C12's P2 (Task 9), C13 (each task its own line).
- **Names.** `as_loopback`, `web_bundle`, `forwarded`, `enrol_web`, `client_of`, `client_address`, `pin_of`, `pair_urls`, `comparison_code_v2`, `build_report(..., web=)`, `DeviceRequests.take`, `item_by_tag`, `Context.bundle`, `Context.unforwarded` and `Context.device_requests` are spelt one way in every task that names them.
- **Review Focus.** Each of the five has its tests in the task that owns the code, named in the header.
- **Proportion.** The tests are most of the plan's length and the bodies of functions are nowhere in it: each code step gives a signature, its rule and its exact values.
