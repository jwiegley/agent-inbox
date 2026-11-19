# Web client recon: what a browser can reuse of the gateway as it is

Read-only survey of the agent-inbox repository at main 13bd448 (2026-11-16). Nothing was run that
starts a service, nothing was changed, no state directory, keychain or network was touched. Paths
are relative to the repository root. "C4.1" and the like are sections of
`docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md` ("contracts"); "design 13.1" is a
section of `docs/superpowers/specs/2026-11-07-agent-inbox-design.md`. "The host" is the Mac the
gateway runs on. Where a statement rests on general browser behaviour and not on this code, it is
marked "(browser fact, not from the repo)"; those are the ones to verify before a design leans on
them.

## The three facts most likely to change the web app's design

1. **Two listeners are two origins, and the gateway has no CORS, no name and a certificate no
   browser trusts by default.** The gateway binds two IPv4 addresses (LAN and WireGuard) on one
   port (`gateway/agent_inbox/api/app.py:118-125`, `:211-226`), with a leaf certificate from its
   own private CA whose only SANs are those two IP addresses and whose lifetime is 3,650 days
   (`gateway/agent_inbox/tlsid.py:37`, `:121-122`, `:163`). The native app does not use the trust
   store at all: it pins the leaf key's SHA-256 from the pairing link and "checks nothing else: no
   chain, name or date" (`app/AgentInboxCore/Sources/AgentInboxCore/Net/PinnedTransport.swift:4-9`,
   contracts C0.1 line 33). A browser cannot pin; it needs the CA installed and trusted on each
   device, and it treats `https://<lan-ip>:port` and `https://<wg-ip>:port` as different origins,
   each with its own IndexedDB and so its own key. A page from one origin calling the other needs
   CORS preflight, which the gateway answers 401 `signature_missing` with no CORS headers
   (`app.py:369-395`; no `Access-Control`, `OPTIONS` or `Origin` handling exists anywhere under
   `gateway/agent_inbox/`).
2. **Request signing ports to WebCrypto with no change to the server's verification, but pairing
   does not port honestly without server changes.** The signature is ECDSA P-256 over SHA-256 in
   raw `r||s`, 64 bytes (`gateway/agent_inbox/sigs.py:104-116`), carried in three ordinary headers
   a `fetch` can set (`sigs.py:29-33`), with no attestation checked anywhere (contracts C4.6 line
   1254, design 13.3 "Without device attestation"). But the pairing body must name a `platform` in
   `ios|ipados|macos|simulator`, a `key_storage` in `secure-enclave|software` and a `roster_guard`
   in `biometry|companion|user-presence` (`gateway/agent_inbox/pairing.py:48-50`, `:353-366`);
   production refuses `software` (`pairing.py:134-135`); every sync must report a `build`
   (`gateway/agent_inbox/api/reads.py:416-420`) and production raises a standing notice for any
   build that is not an approved commit (`gateway/agent_inbox/builds.py:321-337`); and the notifier
   is on only while its named device is active with platform `ios`
   (`gateway/agent_inbox/notify/notifier.py:93-100`).
3. **The undo window, one-answer-wins, idempotency, stream membership, counts, status words and
   almost every line shown are the gateway's; the big client-side body (Core: 22,143 lines, 1,761
   tests) is state machines and presentation around them.** A hold is placed and timed on the
   gateway (`hold_ms` in the request, `gateway/agent_inbox/holds.py:81`, `:131-148`; undo is
   `DELETE /v1/holds/{hold_id}`), so no timing rule depends on the client staying alive. The
   offline outbox, the local SQLite store, drafts, the audit-chain check and the Positron
   in-memory rule exist only on the client; a web client that is online-only can drop the first
   three, because a client with no cursor is already served by the 410 `resync` path (contracts
   C2.5).

## 1. Transport and trust

**How HTTPS is served.**
- TLS 1.3 only, minimum and maximum (`gateway/agent_inbox/tlsid.py:59-65`).
- The identity is made by the gateway at first start: a P-256 CA (subject `agent-inbox CA
  <hostname>`, `tlsid.py:142-150`) and a P-256 leaf it signs (`tlsid.py:153-166`). The leaf's
  subject is `CN=<LEAF_NAME>`, the host's short name (`tlsid.py:35`, `:156`); its
  SubjectAlternativeName holds exactly the two configured IPv4 addresses as IP SANs and no DNS
  name (`tlsid.py:121-122`, `:163`). `_leaf_matches` re-issues the leaf whenever its SAN set is
  not exactly those two addresses (`tlsid.py:125-132`), so adding a DNS name is a code change, not
  a configuration change.
- Validity: from one day before issue for 3,650 days (`tlsid.py:36-37`, `:135-139`).
- Files: `tls/ca.pem`, `ca.key`, `leaf.pem`, `leaf.key` in the state directory, modes 0700/0600
  (`tlsid.py:12-13`, `:68-89`).
- aiohttp, one `AppRunner`, one `TCPSite` per address, access log off
  (`gateway/agent_inbox/api/app.py:211-226`, `:193`). HTTP/1.1; keep-alive timeout 10 s
  (`app.py:103-104`, `PRE_AUTH_READ_S` at `:64`).

**Address and port.** Two IPv4 addresses from `gateway.toml` keys `lan` and `wg`, both required,
unicast (`gateway/agent_inbox/config.py:189-204`, `:280-281`); port 7443 production, 7444
development, overridable (`config.py:18`, `:257-259`). No other address, no IPv6 (contracts C0.1
line 30; design 13.1). `/v1/ha/*` is served on the LAN listener only (`app.py:351-352`).

**How the native app trusts it.** The pairing link carries `pin`, the SHA-256 of the leaf's DER
SubjectPublicKeyInfo (`gateway/agent_inbox/pairing.py:77-83`, `tlsid.py:47-56`). The app's
`URLSession` delegate accepts a server only when the leaf's key has that pin and follows no
redirect (`PinnedTransport.swift:4-31`; `Security/CertificatePin.swift`). The session keeps no
cookies and no cache (`PinnedTransport.swift:22-29`).

**What a browser would see at that address today.**
- First a certificate error: the issuer is a private CA not in any trust store. With `ca.pem`
  installed and trusted on the device the chain would verify against the IP SAN. Home Assistant
  already verifies this way (contracts C0.1 line 34; `homeassistant/packages/agent_inbox.yaml:23`).
- (browser fact, not from the repo) Apple's platforms refuse TLS server certificates valid for
  more than 825 days even under a user-installed CA; the leaf's 3,650 days (`tlsid.py:37`) would
  then fail in Safari on iPhone and Mac until the leaf is re-issued shorter. Verify before design.
- After the certificate: any `GET` without the three signature headers gets 401 with the JSON body
  `{"error": {"code": "signature_missing", "reason": "Request not signed.", ...}}`
  (`app.py:369-374`, `gateway/agent_inbox/sigs.py:69-70`, `gateway/agent_inbox/vocab.py:20`). That
  holds for `/`, for any path no route takes, and for `OPTIONS`: authentication runs before the
  router's 404 surfaces. `gateway/tests/test_app.py:206-217` pins exactly this (unsigned GET of an
  unrouted path is 401 `signature_missing`; signed, it is 404 `not_found`).

**Where the server assumes its client is not a browser.**
- No CORS handling of any kind; no response header is set except on the event stream
  (`gateway/agent_inbox/api/reads.py:101`).
- No cookies, no sessions: every request is authenticated by its own signature (`app.py:369-395`).
- Custom scheme links: the pairing link is `agentinbox://pair?...` (`pairing.py:83`); a
  notification's link is `agentinbox://item/<tag>` or `agentinbox://stream`
  (`gateway/agent_inbox/notify/compose.py:35`, `:180-182`).
- Certificate pinning in place of a public CA (above).
- No static file, HTML page, redirect or security header (section 7).
- The pairing vocabulary names Apple platforms and Apple key guards only (section 2).
- The event stream's cursor is in the signed query and `Last-Event-ID` is ignored
  (`reads.py:95-99`; contracts C2.4 line 634): it is designed for a client that sets headers, which
  the browser's `EventSource` cannot do (section 3).

## 2. Authentication of a device and of each request

### The pairing flow (contracts C6; design 13.3)

1. `agent-inbox pair --name <name>` at the host's terminal (`gateway/agent_inbox/cli.py:186`).
   Production first demands the host's "factor", something no process of the user's can produce:
   LocalAuthentication (Touch ID or Apple Watch approval) through a small Swift helper, or a
   YubiKey touch (`gateway/agent_inbox/config.py:20`, `gateway/agent_inbox/factor.py`,
   `gateway/factor/hera_factor.swift`; contracts C4.6 line 1238). Development has none
   (`config.py:263-264`).
2. It issues a one-time code, 128 random bits, valid 300 s, stored only as its SHA-256
   (`pairing.py:46`, `:86-94`), and prints a QR code and the same link as text:
   `agentinbox://pair?v=1&env=<prod|dev>&gw=<name>&code=<22>&lan=<ipv4>:<port>&wg=<ipv4>:<port>&pin=<64 hex>&exp=<unix s>`
   (`pairing.py:77-83`; contracts C6.1).
3. The device makes two fresh P-256 keys, `sig` and `roster`, and posts `POST /v1/pair` signed
   with the new `sig` key under `keyid="pair:<87 base64url chars of the 65-byte point>"`
   (contracts C6.2, C4.4 line 1225; `app.py:414-423`). Body: `code`, `name`, `platform`, `model`,
   `os`, `key_storage`, `roster_guard`, `sig_key`, `roster_key`, `build`, `rekey`. The body cap
   for this call is 4 KiB (`app.py:60`, `:341`).
4. The gateway checks, in order: the code; in production `key_storage == "software"` (403
   `software_key_refused`) then `platform == "simulator"` (403 `simulator_refused`); both keys are
   points on P-256; the signer is the body's `sig_key`; neither key was ever enrolled before
   (409 `key_reused`) (`pairing.py:104-173`). It answers 202 with `device_id`, `state: pending`,
   `awaiting`, and `comparison_code`.
5. The comparison code is six digits: SHA-256 of `"agent-inbox pair v1" LF code LF sig_key LF
   roster_key LF pin`, first 8 bytes big-endian, mod 1,000,000 (`pairing.py:97-101`; contracts
   C6.3; app: `Security/ComparisonCode.swift`). The device computes it itself, compares with the
   202's, and shows it; the terminal shows the same and asks for a y/N, which takes the factor
   again (`cli.py:186` onward; `pairing.py:176-205`).
6. Meanwhile the device polls `GET /v1/sync` every 2 s
   (`app/AgentInboxCore/Sources/AgentInboxCore/App/PairingFlow.swift:22`, `:67`); a pending
   device may sign only that call and gets 403 `device_pending` until active (`app.py:78-80`,
   `:382-390`). A pending device is dropped 600 s after its POST (`pairing.py:47`, `:275-288`).
7. A second device, once another is active, also awaits `device`: an enrolled device approves it
   with its `roster` key, `POST /v1/devices/{device_id}/approve` (`pairing.py:151`, `:208-225`).
8. Roster: every device, revoked ones included, as C6.5's object (`pairing.py:313-331`), served in
   every sync (`reads.py:225`). Revoke: `agent-inbox revoke` at the terminal, no factor
   (`cli.py:297`), or `POST /v1/devices/{device_id}/revoke` with `{"confirmed": true}` signed by
   another device's `roster` key; a device cannot revoke itself (`pairing.py:228-272`;
   `gateway/agent_inbox/api/roster.py:43-60`). Revocation closes the device's streams at once
   (`roster.py:58-59`).
9. Rekey: `agent-inbox pair --rekey <device>` replaces the roster key after its guard's enrolment
   changed; posted to `/v1/pair` signed `<device>.sig` (`pairing.py:139-166`; contracts C6.4).

### How each later request proves its device (contracts C4)

- **Keys.** Two per device, both P-256. `sig` signs every call but three; `roster` signs
  approve, revoke and breaker reset (`app.py:72-77`, `:426-435`). In the native app both are
  Secure Enclave keys, the persisted blob kept as a keychain generic-password item
  (`Security/SecureEnclaveKey.swift:148-214`, `Security/SecretStore.swift`, `Security/KeyRing.swift`).
  `sig` has no biometric condition; `roster` is made under Face ID / Touch ID / Apple Watch /
  login password and asks afresh for every signature (`SecureEnclaveKey.swift:225-239`;
  contracts C4.4).
- **Headers**, exactly three, matched by fixed regular expressions (`sigs.py:29-33`):
  `Content-Digest: sha-256=:<base64 SHA-256 of body>:`,
  `Signature-Input: inbox=("@method" "@path" "@query" "content-digest");created=<10 digits>;keyid="<id>";nonce="<22 base64url>"`,
  `Signature: inbox=:<base64 of 64 bytes>:`. A header given twice is `signature_malformed`
  (`sigs.py:60-80`).
- **What is signed.** Five lines joined by LF: method, raw path as sent, `?` plus raw query as
  sent, the Content-Digest value, and the signature parameters byte for byte
  (`sigs.py:89-101`; `app.py:438-450` builds it from `request.rel_url.raw_path` and
  `raw_query_string`). The body is covered through its digest, recomputed over the raw bytes
  (`sigs.py:53-57`). An empty body uses the digest of zero bytes (`sigs.py:25`).
- **Signature format.** ECDSA P-256 over SHA-256, raw `r||s`, exactly 64 bytes; the gateway
  converts to DER itself and does not require low S (`sigs.py:104-116`).
- **Replay and clock.** `created` within +/-60 s of the gateway's clock (`sigs.py:26`, `:83-86`);
  a `(keyid, nonce)` cache of 600 s, filled only after the signature verifies
  (`sigs.py:136-144`, `gateway/agent_inbox/store.py:166`). Every transmission, retries included,
  takes a new nonce and `created` (contracts C3.1 line 682).
- **Order of checks** (`app.py:369-395`): header grammar, `created`, key lookup and device state,
  key type for the call, body digest, signature, nonce; only then is the body parsed.
- **Before authentication** (`app.py:331-366`): request line plus headers at most 8 KiB, body at
  most 64 KiB (4 KiB for pairing), at most 4 bodies in flight per source address, and a per-address
  rate of 300 a minute with a burst of 60 (`gateway/agent_inbox/limits.py:80-90`).

### Could a browser do the same with WebCrypto, with no change to verification?

**Yes for the per-request signature.** Point by point:
- Key type: ECDSA P-256 is what the gateway takes and nothing else (`sigs.py:110`). (browser fact)
  WebCrypto generates ECDSA P-256 keys, can mark the private key non-extractable, exports the
  public key as the 65-byte uncompressed point (`raw` format), and a `CryptoKey` can be kept in
  IndexedDB.
- Signature format: the gateway wants raw `r||s` (`sigs.py:108`). (browser fact) WebCrypto's ECDSA
  output is `r||s`, not DER, so no conversion is needed. Low S is not demanded.
- Hash: SHA-256 for the body digest and the signature; both are WebCrypto's.
- Headers: `Content-Digest`, `Signature-Input`, `Signature` are plain names. (browser fact) None is
  on the list of header names a script may not set. The gateway ignores every other header and
  does not check `Content-Type` (`app.py:238-248` parses the body's bytes only).
- Path and query: the client must sign exactly the target it sends. Every id alphabet is legal in
  a path segment as it stands (contracts C0.5 line 87), and the gateway does not enforce the
  query-encoding rule, it only reads the raw target (`app.py:442`). A client that percent-encodes
  query values as C4.2 says (everything outside `A-Z a-z 0-9 - . _ ~ : ,`) sends a URL the
  browser's URL parser does not rewrite. The Swift encoder is 49 lines
  (`Security/QueryEncoding.swift`).
- Nonce: 16 random bytes in base64url, 22 characters (`RequestSigning.swift:83-88`);
  `crypto.getRandomValues` serves.
- No attestation is checked anywhere, and the contracts say so (C4.6 line 1254).
- Test vector S1 (contracts C12) is a whole signed request with fixed key, nonce and `created`
  that any implementation must verify; P1 gives the pin and comparison code.

**Every point where the answer is no, or not honestly, without a server change:**

| Point | Why | Evidence |
|---|---|---|
| `EventSource` for the stream | The stream is a signed GET; `EventSource` sets no headers. A browser must read `/v1/stream` with `fetch` and a streamed body, and parse the event-stream format itself (the app's parser is 131 lines) | `reads.py:95-111`; `Net/SSE.swift` |
| `key_storage` | Only `secure-enclave` or `software` are accepted; production refuses `software` with 403. A WebCrypto key is not a Secure Enclave key; claiming `secure-enclave` would be the device's false word (nothing proves it) | `pairing.py:49`, `:134-135`, `:363` |
| `platform` | Only `ios`, `ipados`, `macos`, `simulator`; no value for a browser. Production refuses `simulator`. The value shows in the roster and in the terminal's confirmation line | `pairing.py:48`, `:136-137`; `vocab.py:414-428` |
| `roster_guard` | Only `biometry`, `companion`, `user-presence`; a missing value reads as `biometry`. A plain WebCrypto key has no guard at all. A WebAuthn credential could give a biometric guard, but its signature is over the authenticator's own data, not over C4.2's base, so `verify_raw` would refuse it: that would need a change to verification | `pairing.py:50`, `:360-365`; `sigs.py:104-116` |
| `build` on every sync | A missing `build` is 400 `malformed`; it must be `dev` or 40 hex. In production anything that no `build-approve` record approved raises the notice `pipe:build-unapproved` ("Installed build matches no approved commit"), once per device and reported build | `reads.py:416-420`; `pairing.py:369-382`; `builds.py:321-356` |
| The notifier's device | The notifier is on only while `ha_iphone` names an active device whose platform is `ios` (or `simulator` in development). If the phone's only pairing is a browser's, some device must still carry `ios` or the rule changes | `notifier.py:93-100`; `config.py:230-232` |
| The pairing link | `agentinbox://pair?...` opens nothing in a browser. Its contents (code, pin, two addresses) can be pasted into a page with no server change, as the Mac build already takes a pasted link (`Security/DeepLink.swift:267-277`), but the scheme itself is useless to a web app | `pairing.py:83` |
| The pin | The comparison code covers `pin`, and natively the TLS delegate enforces the same pin. A page cannot read its connection's certificate, so in a browser the pin is only a string from the link: the comparison code still binds the two keys and the code, but no longer proves which server the page talked to. Trust in the server then rests on the installed CA alone | `pairing.py:97-101`; `PinnedTransport.swift:4-9` |
| Two addresses, one key | The link names two listeners and the app moves between them under one key (`Net/ListenerPolicy.swift`, `Net/GatewayClient.swift:197-232`). In a browser each is its own origin with its own storage; one key cannot serve both, and cross-origin calls are blocked (fact 1) | `app.py:118-125` |
| Key loss | (browser fact) Script-writable storage, IndexedDB included, can be evicted by the browser (Safari's seven-day rule for sites not used; private windows; "clear website data"). A lost key cannot be re-enrolled, since no key is ever enrolled twice, and a new pairing needs the factor at the host's terminal twice | `pairing.py:146-147`, `:437-439` |

## 3. The API surface

All paths are under `/v1`. Every call but the two `/v1/ha/*` is signed (C3.1). "Held" means the
write carries `hold_ms` (0 to 10,000) and answers 202 with a `hold_id` that `DELETE /v1/holds/{id}`
cancels until it falls due. Route registrations: `api/roster.py:71-74`, `api/router.py:54`,
`api/builds.py:76-77`, `api/reads.py:199-204`, `api/fleet.py:122-124`, `api/writes.py:258-261`,
`api/chats.py:236-241`, `api/ha.py:156`. No GET allows HEAD (`allow_head=False` throughout).

| Method and path | Does | R/W | Key | Screen in the native app |
|---|---|---|---|---|
| `POST /pair` | begin pairing or rekey; 202 | W | `pair:` or sig | pairing |
| `POST /devices/{id}/approve` | approve a pending device | W | roster | settings / devices |
| `POST /devices/{id}/revoke` | revoke another device | W | roster | settings / devices |
| `POST /breaker/reset` | clear the tripped breaker | W | roster | health |
| `GET /sync?after&limit&audit_after&build&profile_expires` | a page of the event log (max 500), audit summaries, roster, counts, health, server time | R (also stores the reported build) | sig | every screen's data; pairing poll |
| `GET /stream?after` | the log after the cursor, then live, as `text/event-stream`; frames `item`, `message`, `hold`, `roster` with ids, and `counts`, `health`, `fleet` without | R, streams | sig | stream, item, chat, badges, freshness |
| `POST /presence` | `{foreground, touched_at}`; 204; memory only | W | sig | app-wide |
| `GET /items?state=open` | open items as snapshots plus `head` | R | sig | resync |
| `GET /items?ids=` | up to 50 rows on screen, with Positron text | R | sig | stream rows (Positron) |
| `GET /items/{item_id}` | one item whole, with context | R | sig | item screen, chat |
| `GET /history?since&q&limit&cursor` | history pages, server-side search | R | sig | history, resync |
| `GET /chats/{chat_id}/messages?before&limit` | a chat's messages, newest first | R | sig | chat |
| `GET /sessions/{session_id}/pane` | pane text captured now | R (runs a capture) | sig | pane |
| `POST /items/{item_id}/answer` | answer; held | W | sig | item, stream swipe, key commands |
| `DELETE /holds/{hold_id}` | undo | W | sig | undo strip |
| `POST /items/{item_id}/read` | mark read / noise / unread; held | W | sig | item, stream, history |
| `POST /items/read` | batch-read up to 200 notices; held | W | sig | stream |
| `POST /items/{item_id}/reply` | one-line reply to a card; held | W | sig | reply sheet |
| `POST /items/{item_id}/chat` | open the item's chat (200) or held Chat (202) | W | sig | item |
| `POST /items/{item_id}/more`, `/drop` | steward question's More / Drop; held | W | sig | item |
| `POST /chats` | open a chat with a session | W | sig | fleet, session detail |
| `POST /chats/{chat_id}/messages` | send a message; held; carries `shown_message_id` | W | sig | chat |
| `POST /chats/{chat_id}/messages/{message_id}/resend` | Send again; held | W | sig | chat |
| `POST /chats/{chat_id}/done` | Done for now; held | W | sig | chat |
| `POST /stewards/{name}/digest` | ask a steward for its digest; held | W | sig | steward detail |
| `POST /decisions/{steward}/{decision}/undo` | undo a decision; held | W | sig | steward detail |
| `GET /fleet` | dashboard snapshot with `fleet_rev` | R | sig | dashboard / fleet, topics |
| `GET /sessions?ids=` | said and doing lines for rows on screen; may be held up to 5 s | R | sig | dashboard rows |
| `GET /sessions/{session_id}` | a session's detail with last response | R | sig | session detail |
| `GET /stewards/{name}[?digest=1]` | a steward's detail | R | sig | steward detail |
| `GET /router` | review of the director's code since the approved copy | R (runs git) | sig | health / review |
| `POST /router/approve` | approve that review's head | W | sig | review |
| `GET /builds` | review of the app repository since the approved build | R (runs git) | sig | **native-only**: build review |
| `POST /builds/approve` | approve a commit for the refresh to install | W | sig | **native-only** |
| `POST /refresh` | ask the host to rebuild and reinstall this device's app | W | sig | **native-only** |
| `POST /ha/answer` | Home Assistant's intake of a notification button | W | HA secret, LAN only | none (Home Assistant) |
| `POST /ha/report` | Home Assistant's failure report | W | HA secret, LAN only | none (Home Assistant) |

**Streaming and currency.** One mechanism: server-sent events on `GET /v1/stream`. No WebSocket,
no long poll, no ETag anywhere. Cursors: `after` (event seq) and `audit_after` on sync and stream;
`cursor` (opaque) on history; `before` (message seq) on chat messages.
- Sync repeats until `next == head` on open, on return to the foreground, on reconnection and on
  pull to refresh (contracts C2.4 line 587). A cursor outside the kept range is 410 `resync`; the
  client then reads open items and history and resumes from the returned `head`
  (`reads.py:339-346`; contracts C2.5).
- The stream replays in pages of 500, then goes live; a comment line every 15 s
  (`gateway/agent_inbox/context.py:46`); the app counts a stream dead after 60 s without a byte
  (`PinnedTransport.swift:17`) and reconnects after 1, 2, 4, 8, 16, then 30 s, syncing first
  (`Net/ReconnectPolicy.swift`).
- `fleet` frames carry only a revision; the app re-reads `GET /v1/fleet` on a changed revision and
  every 30 s while a fleet view is shown (contracts C2.4 line 632).
- Pane: re-read every 2 s while shown (`Side/PaneModel.swift:42`). Pending pairing: sync every 2 s.
  Presence: at most one touch report per 10 s (`Net/Presence.swift`).
- Paced reads per device, in memory: items 30/min, history 10/min, pane 30/min and never two in a
  second, on-screen sessions 30/min, details 30/min (`limits.py:93-113`; contracts C3.2 line 743).

**Moot for a web app:** `GET /v1/builds`, `POST /v1/builds/approve`, `POST /v1/refresh`, the
`build` and `profile_expires` query of sync, the health snapshot's `builds[]`, and the notices
`refresh-failed` and `build-unapproved`.

## 4. What the client does itself

`app/AgentInboxCore` is a Swift package with no UI import (it imports Foundation, Observation,
CryptoKit, Security, LocalAuthentication, GRDB only). 22,143 source lines; 120 test files, all
Swift Testing, 37,731 lines, 1,761 `@Test` functions (line counts and counts by grep; the grouping
of test files under modules below is by file name and is mine). The SwiftUI shell
(`app/AgentInbox`) is a further 11,892 lines, with 191 XCUITest functions in 4,340 lines.

| Module | Lines | What lives here | Tests | Pure? |
|---|---|---|---|---|
| `Wire/` | 3,305 | Codable models of every wire object, canonical JSON, wire time, ids, hex | 133 | pure |
| `Digest/` | 76 | the display digest's document and hash | 21 | pure (CryptoKit SHA-256) |
| `Security/` | 1,354 | request signing, query encoding, comparison code, pin, pairing-link parser, key ring, audit-chain check, answer journal, roster watch, device alarms, Secure Enclave keys, roster guard | 116 | signing, encoding, link, audit: pure. Keys, guard, keychain: platform |
| `Net/` | 1,761 | endpoints table, gateway client (sign, listener order, retries), sync engine, SSE parser, reconnect, presence throttle, pinned transport | 119 | all but `PinnedTransport` (224) |
| `Store/` | 910 | SQLite store through GRDB, schema, retention (content 7 days, metadata 30) | 43 | logic pure, storage is GRDB |
| `Stream/` | 1,276 | rows in two runs, held arrivals and the "n new" pill, filters, row marks and swipe actions, the pass, ages, freshness line | 163 | pure |
| `Item/` | 4,145 | `AnswerFlow` (2,307: tap to outcome, hold and Undo, strip, sending and queued marks, drafts, outbox flush), outbox (270), answer bar, pager, item copies ("Changed - Show new version"), reply-text checks, Markdown block parser (375) | 333 | pure but for GRDB in `Outbox` and `AttributedString` in Markdown inline |
| `Chat/` | 1,097 | chat entries, folding, first unread, composer and draft, confirmations, `shown_message_id`, scroll rule | 113 | pure |
| `Side/` | 2,496 | fleet model, sections, presentation, rows on screen, details, pane, review, roster models | 218 | pure but `RosterModel` (LocalAuthentication) |
| `History/` | 377 | history days, search state | 41 | pure |
| `Positron/` | 231 | in-memory text cache with epochs, row fetch pacing | 21 | pure |
| `Measure/` | 541 | settings, timing log (device-local, GRDB), full-swipe rule | 53 | pure but storage |
| `App/` | 2,880 | `InboxApp` (1,624: wiring, foreground/background, purge, revocation), pairing flow, key map (205), front rule, split columns, Mac window rules | 210 | pure logic; much of it is Apple-specific in purpose |
| `Build/` | 89 | build commit, provisioning profile expiry, expiry line | (in Stream's 163) | native-only |
| `Lines.swift` | 1,601 | every line the device composes itself | 3 direct, more through others | pure |
| `AgentInboxFixtures` | 3,880 | `FakeGateway` (3,596, a Swift stand-in for the gateway), scripted transport, 50 JSON fixtures | 172 | test support |

**By the behaviours asked about.**

- **Answer flow and the undo window.** The window itself is the gateway's: the request carries
  `hold_ms`, the gateway persists the hold with its due time, applies it, and announces it as
  `hold` events (`holds.py:131-148`; contracts C3.1 lines 664-676). The client computes only the
  value (`Item/HoldPolicy.swift`: setting 0 to 5 s, doubled under VoiceOver, at most 10,000) and
  runs the strip: which write the Undo belongs to, when to stop offering it, and what to do when a
  202 is lost (`Item/AnswerFlow.swift:71-108`). Client-only: the strip, `sending`/`queued` marks,
  the lost-202 rules. Server: the timing, the drop on restart, one-answer-wins (409
  `already_answered` with `winner`), idempotent replay by id.
- **Outbox and offline queue.** Client-only (`Item/Outbox.swift`, in SQLite). Entries within 600 s
  go by themselves when the gateway answers; older answers wait under "Not sent (n) - Review";
  risky, protected and Positron items never queue; a Reply and a held Chat never queue
  (`Outbox.swift:63-97`; contracts C3.3 line 815). The gateway only knows the `outbox: true` flag
  and refuses it on risky items.
- **Drafts.** Client-only: a chat composer's draft and a sheet's draft in the store's `localMark`
  table, Positron drafts in memory only (`Store/InboxStore.swift:458-467`, `Item/SheetDraft.swift`).
- **Send again and holds.** Whether a message offers Send again is the gateway's
  (`delivery.resend`, contracts C3.4 line 854); the client makes the new `resend_id` and the tap.
- **What the chat showed (handover).** The client names the newest agent message its list showed
  at the tap (`Chat/ChatModel.swift` doc, lines 68-76) and sends it as `shown_message_id`; the
  capture and routing are the gateway's (contracts C3.4 lines 834-852). A body without the key is
  accepted and the gateway then uses its own newest agent message, so a thin client may omit it at
  the cost of the binding to what was actually on screen.
- **Read and unread.** Stream membership and state are the gateway's (`stream`, `state`; contracts
  C1.1 line 144, C1.4). Client-only: the "unopened" dot (`localMark.opened`,
  `InboxStore.swift:430-440`) and where a chat's reading resumes (last message seen).
- **Sorting and grouping.** Membership and run are served; the client orders each run by oldest
  `since` first (contracts C1.1 line 144), gathers items of unreachable hosts into a group at the
  end of their run, and holds arrivals off the list while it is touched
  (`Stream/StreamModel.swift:66-76`, `Stream/DrawnStream.swift`).
- **Counts and badges.** All numbers come from `counts` (contracts C2.6); the client sets the app
  icon badge from `counts.badge` (`Net/SyncEngine.swift:77-84`, `app/AgentInbox/Platform/BadgeSetter.swift`).
- **Key commands.** A pure key map (`App/KeyMap.swift`, 205 lines, 6 tests) plus a 916-line SwiftUI
  binding (`app/AgentInbox/Views/KeyCommands.swift`). Client-only.
- **Markdown with tables.** A hand-written block parser, pure and tested
  (`Item/MarkdownBlocks.swift`, 375 lines; `MarkdownTableTests`, 11), with inline spans through
  Apple's `AttributedString(markdown:)` and a link filter that lets only `https` open
  (`MarkdownBlocks.swift:73-85`, `app/AgentInbox/Views/MarkdownView.swift:1-16`). Client-only.
- **Time formatting.** Ages (`Stream/Ages.swift`, 82 lines) and the device's own lines with clock
  times (`Lines.swift`) are client-side. Every line the gateway composes (`error.reason`,
  `receipt.text`, `reason.text`, `delivery.line`, notices) arrives ready, with times already in the
  host's zone (contracts C11.0), and is shown as it stands.
- **Dashboard status words.** The gateway derives each session's `status`, its `reason.text` and
  its `doing` line (`gateway/agent_inbox/shape/fleet.py`; contracts C3.8 line 1124). The client maps
  the nine `status` values to their words and composes section headers, ages and "as of" greying
  (`Side/FleetPresentation.swift`, `Side/FleetSections.swift`; contracts C11.10).
- **Deep links.** 38 lines (`Security/DeepLink.swift`): `item/<tag>` syncs then finds the item by
  its served `tag`; `stream`; `pair?`.
- **The device's checks on the gateway.** Client-only by intent: the audit chain is verified link
  by link from a stored checkpoint, each answer id the gateway attributes to the device is checked
  against the device's own journal, and the roster is watched for a device this one did not see
  approved (`Security/AuditChain.swift`, `AnswerJournal.swift`, `RosterWatch.swift`,
  `DeviceAlarm.swift`; contracts C2.4 lines 607-609). A thin client that leans on the gateway loses
  exactly these, since they exist to catch the gateway or another process misusing the device's
  name.
- **The display digest.** Computed on the client from what it rendered and sent with each answer;
  the gateway recomputes and refuses a mismatch (`Digest/DisplayDigest.swift`; `AnswerFlow.swift:303`).
  The item also carries the gateway's own `display_digest`, so a client could echo it, but then the
  answer is no longer bound to what the client actually drew.
- **The Positron rule.** Server: Positron text is withheld from sync, stream and stored forms and
  comes only from four item calls and two session calls (`reads.py:349-373`; contracts C1.6).
  Client-only discipline: hold it in memory, never store it, drop it when the app leaves the front
  (`Positron/PositronTextCache.swift`; design 13.13).

**Test vectors a port could reuse.**
- Language-neutral, in the contracts' C12 (lines 2843-2978): D1 to D3 (display digest, with exact
  canonical bytes), S1 (a whole signed request), P1 (pin and comparison code), A1 (audit chain),
  H1 (tag and group derivations).
- `gateway/tests/fixtures/digest_vectors.json` (three digest vectors) and `item_d1.json`.
- The 50 JSON files under `app/AgentInboxCore/Sources/AgentInboxFixtures/Resources/`: served
  shapes of items, chats, fleet, health, history, pane and manifests of events. They are wire
  samples a JavaScript decoder and renderer can read as they are.
- The Swift tests themselves are code with inline values (seven uses of parameterized
  `arguments:` in all), so the expectations port by translation, not by loading tables.
- The development gateway is the strongest reusable harness: `agent-inbox --env dev serve` with
  its fixture fleet serves the same API on port 7444, accepts `key_storage: software` and
  `platform: simulator`, takes `build=dev` without a notice, needs no factor, and carries a fake
  Home Assistant (contracts C4.6; `gateway/README.md` "The development gateway"). A browser client
  can be developed against it with no gateway change beyond serving the page and trusting its
  certificate.

**Duplicated on the server (a thin client can lean on it):** hold timing and Undo; idempotency and
replay; one answer wins; stream membership, run, counts and badge number; item state and reasons;
every refusal's line; receipt and delivery lines; the status word, reason and doing line; reply
text checks (the app's `Item/ReplyText.swift` repeats the gateway's `sanitize.one_line` only to
refuse sooner); history search; sanitizing; the 410 resync path that makes a local store optional.

**Only on the client:** the offline outbox and its 600 s rule; the local store and retention;
drafts; opened marks and chat read position; arrival holding and the pager's advance to the next
item; the strip; key commands; Markdown rendering; ages and the freshness line; the audit, journal
and roster checks; the Positron memory rule; presence reporting; listener choice and retries;
`shown_message_id` at the tap; the display digest computed from what was drawn.

## 5. Notifications

- The gateway composes each notification and posts it to a Home Assistant webhook; a fixed script
  there validates the body and calls the phone's companion-app notify action
  (`gateway/agent_inbox/notify/compose.py`, `homeassistant/packages/agent_inbox.yaml:36-148`).
  Home Assistant addresses the phone by the notify action named in its own secrets
  (`agent_inbox.yaml:112`, `:138`, `:144`); the gateway never addresses the phone.
- **What a tap opens.** The body's `url`, and the Open button's `uri`, are
  `agentinbox://item/<tag>` for an item and `agentinbox://stream` for the summary. The script maps
  `url` to the companion app's `data.url` and Open to its `URI` action (`agent_inbox.yaml:119-120`,
  `:141`, `:147`). Nothing comes back to the gateway from a tap on either.
- **Where the target is fixed.** Not configuration: two literals in
  `gateway/agent_inbox/notify/compose.py:35` and `:180-182`; the script's pattern
  `link_re: '^agentinbox://(?:item/[0-9a-f]{16}|stream)\Z'` (`agent_inbox.yaml:50`), which refuses
  any other link; the contracts (C7.1, C7.2's table of what the script checks); the fake Home
  Assistant, which validates with the package's own template
  (`gateway/agent_inbox/devfleet/fakeha.py`); and the app's own parser (`Security/DeepLink.swift`).
- **What would change for a tap to open a web page.** The two literals become an `https` URL of
  the gateway (which of its two addresses is the open question, since the gateway cannot tell where
  the phone is); `link_re` in the Home Assistant package, which is installed by hand on Home
  Assistant; C7.1/C7.2; and the tests that pin the scheme: `gateway/tests/test_compose.py` (4
  places), `gateway/tests/test_fakeha.py` (2), `homeassistant/tests/test_ha_package.py` (5). The
  web page then needs a route that takes a tag, syncs, and finds the item whose served `tag`
  matches, as the app does. Whether the companion app opens an `https` `url` in the system browser
  or in its own web view is **not found** in the repository; `gateway/README.md:255` lists "a
  custom-scheme uri opening the app from the Lock Screen" among the by-hand tests still to be run.
- **What assumes the native app is installed.** The link scheme (above). `ha_iphone` must be a
  roster device with platform `ios` for the notifier to be on (`notifier.py:93-100`), and that
  device's revocation voids every nonce (`pairing.py:265-269`). The policy holds a notification
  back while a device reports presence (in front and touched within 60 s; contracts C7.8, CC-64),
  which depends on the client posting `/v1/presence`.
- **What does not depend on the client.** Answering from a notification's buttons goes Home
  Assistant to `POST /v1/ha/answer`, authenticated by a shared secret's hash and the source address
  (`gateway/agent_inbox/api/ha.py:99`, `:190-192`), and is recorded under the pseudo device `ha`.
  It works the same with no app of any kind installed.

## 6. What is native-only, and what must stay

**Exists only because the client is a sideloaded native app (would fall away):**
- `tools/agent_inbox_refresh.py` (591 lines) and its tests; `tools/com.newartisans.agent-inbox.refresh.plist`
  (the nightly and on-request LaunchAgent); `refresh/devices.json`, `installs.json`, `request.json`,
  `results/`; most of `tools/README.md` (lines 1-180).
- `gateway/agent_inbox/builds.py` (579) and `gateway/agent_inbox/api/builds.py` (77): build review,
  `approve-build` (CLI at `cli.py:446`, call `POST /v1/builds/approve`), `POST /v1/refresh`, the
  results reader run every minute (`gateway/agent_inbox/server.py:632-650`), the notices
  `refresh-failed` and `build-unapproved`, `judged_build` on the device row, the health snapshot's
  `builds[]`, the `not_home` rule; contracts C9, C3.5's builds half, C9.4; design 14.3, 14.4; the
  `app_repo` key of `gateway.toml`.
- The seven-day profile: `Build/` in Core, the freshness line's "Build expires" segments, the
  design's 3.3 table rows about the free team.
- The custom scheme: `CFBundleURLTypes` in `app/AgentInbox/Info.plist`, `Security/DeepLink.swift`,
  the QR scanner, and the scheme in pairing and notification links.
- Apple key machinery: Secure Enclave keys, keychain store, Face ID / Touch ID / Watch / login
  password guards, the enrolment watch and the rekey flow it drives (`pair --rekey`,
  `pairing.py:139-166`, C6.4), `software_key_refused`, `simulator_refused`.
- Certificate pinning: the `pin` field and `PinnedTransport`.
- Mac Catalyst rules: `app/README.md` "The Mac" (lines 167-253), `MacMenus`, `WindowSizeLimits`,
  `ScreenLockObserver`, the idle purge after 10 minutes, the Debug/Release split of keychain
  services and store directories (C4.6 lines 1252-1253), CC-49.
- iOS specifics: Local Network permission probe, shake detector, badge setter, file protection.
- All of `app/` as code (the logic it encodes does not fall away; section 4).

**Must stay whatever the client is:**
- The whole item pipeline: readers, engine, shapes, withdrawal, executors, holds, receipts, store,
  audit, health, limits, kill switch and breaker, sanitizer.
- Request signatures, the nonce cache, the roster, pairing with the host's factor and the
  comparison code, revocation (the network names no one: design 13.2).
- The router copy and its review and approval (`GET /v1/router`, `POST /v1/router/approve`,
  `approve-router`): that is about the director's code, not the app's.
- The notifier, the Home Assistant package and the intake (`notify/`, `api/ha.py`,
  `homeassistant/`), but for the link.
- `tools/inbox-declare` and `docs/fleet-question-instructions.md` (sessions declare questions; no
  client involved).
- The development fleet (`devfleet/`, `devbin/`).
- The gateway's own LaunchAgent (`gateway/launchd/org.newartisans.agent-inbox.plist`).

## 7. Static serving

- **Today: none.** No `add_static`, `FileResponse`, `text/html` or template anywhere under
  `gateway/agent_inbox/`. The only non-JSON response is the event stream (`api/reads.py:101`) and
  the 204 of presence (`reads.py:123`).
- **What adding a bundle and an index page would touch** (all in `gateway/agent_inbox/api/app.py`):
  - `build_app` (`:95-115`): new routes beside the eight groups.
  - `_authenticate` (`:369-395`): its one exemption is `_ha_call`, decided by the matched route's
    canonical path so that no spelling of a path slips past (`:398-402`); static routes need the
    same kind of exemption or every asset is 401 `signature_missing`.
  - `_caps` (`:331-366`): static requests would spend the per-address rate (300 a minute, burst
    60, `limits.py:85`) and the 8 KiB head cap like any other; a page with many files and the API
    calls of its first screen share that burst.
  - `_errors` (`:316-328`): turns aiohttp's 404 and 405 into the JSON `not_found` body, which is
    what a browser would get for a missing asset.
  - `_call_of` and `ROUTE_KEYS` (`:72-77`, `:297-301`): key type by route; unaffected if static is
    exempt.
  - Security headers: none are set today, so a content security policy, `nosniff`, a referrer
    policy and cache rules would all be new, for the pages and arguably for the JSON too.
  - `/v1/ha/*` is confined to the LAN listener by `listener_of` (`:229-235`, `:351`); a similar
    per-listener rule is available if the page should be served on one address only.
  - `handler_args={"keepalive_timeout": 10}` (`:103-104`) and `allow_head=False` on every GET are
    choices a browser will meet (connections close after 10 s idle; no HEAD).
- **Tests that pin this.** No test enumerates the routes table (grep of `gateway/tests/` for a
  route listing finds none; `gateway/tests/test_conductor_route.py:1801` picks one route by path).
  Tests that would notice a change in what unsigned requests get:
  `gateway/tests/test_app.py:45` (`test_auth_order_and_key_types`),
  `:206` (`test_a_call_no_route_takes_is_a_sig_call_then_not_found`: an unsigned GET of an unrouted
  path must be 401, a roster-signed one 403, a sig-signed one 404),
  `:195` (the `/v1/ha/*` 404s), `:140`, `:155`, `:177` (caps before any signature),
  `:595` (TLS 1.3 on both addresses, no access log). `gateway/tests/test_vocab.py` holds the
  refusal lines to the contracts' tables, so new refusal codes need rows there.

## 8. Risks seen from the code, and what gets easier

**Harder or not honourable in a browser.**
1. **One device, two origins** (fact 1). Listener fallback, "home is where the LAN answers"
   (`Net/ListenerPolicy.swift`) and the health view's listener line have no browser equivalent
   without one name for the gateway or CORS on it.
2. **Trust in the server.** No pinning; the CA must be installed per device; the leaf's ten-year
   validity may be refused by Apple's browsers; a re-issued CA silently needs installing again
   (`tlsid.py:73-77`).
3. **The key is only as durable as site storage** and cannot be re-enrolled; each loss costs a
   pairing at the host's terminal with the factor twice (section 2).
4. **Agent-written text in a page that holds a signing key.** Contexts, last responses, pane text
   and chat messages are sanitized of control and format characters and of credentials
   (contracts C0.4) but not of HTML. In a browser any path that puts them into markup lets a
   session's words run as script in the origin whose key signs answers; a non-extractable key can
   still be used by such a script. Natively this class does not exist; the app's only related rule
   is the link filter (`MarkdownBlocks.swift:77-85`). The gateway sets no content security policy
   today.
5. **Roster acts lose their guard.** Approve, revoke and breaker reset are meant to prove a fresh
   biometric match (contracts C4.4). A plain WebCrypto roster key proves nothing more than the sig
   key does; a WebAuthn-backed one needs a change to verification.
6. **Background behaviour.** Presence: the leave-the-front report must be signed, which is
   asynchronous, and a page being hidden or closed may not finish it; `sendBeacon` cannot carry the
   headers. The gateway's rule tolerates this, since presence also needs a touch under 60 s old
   (`reads.py:113-123`). The Positron purge "when the app leaves the foreground, when the screen
   locks, and after 10 minutes idle on a Mac" (design 13.13) depends on events a page gets less
   reliably than an app, screen lock above all. A hidden tab's stream may be suspended; the sync on
   return covers it, as it does natively.
7. **The stream needs a streamed `fetch`,** not `EventSource`, and HTTP/1.1 gives a browser a
   small number of connections per origin, one of which each open tab's stream holds.
8. **Honest self-description at pairing** needs new vocabulary on the server (`platform`,
   `key_storage`, `roster_guard`, `build`), and production's `software_key_refused` is today the
   only thing that keeps a development client off the live fleet (contracts C4.6).
9. **No app badge and no opening by link** unless the page is installed to the home screen (browser
   fact); the unread count would live in the title. Notifications still come through Home
   Assistant, but their tap target must change in three places (section 5).
10. **Device-side storage rules.** "Never cached" for Positron text and the 7/30-day retention
    (design 13.7, 13.13) are promises the native store keeps; a web client must keep them in
    whatever it stores, or store nothing.
11. **Request sizes and timing are not a problem.** 64 KiB bodies, 8 KiB heads (a browser's own
    headers fit easily with no cookies), +/-60 s clock, 10-minute nonce cache: all the same as
    native. The undo window is the server's.

**Easier in a browser.**
- No seven-day signing, no refresh job, no Xcode pin, no build approval, no Developer Mode, no
  three-device limit; one client for phone and Mac, updated by reloading.
- The wire format already fits JavaScript: every number is an integer within +/-(2^53 - 1), no
  floats anywhere, strings are valid UTF-8 with no lone surrogates, timestamps are fixed-width
  strings (contracts C0.3, C0.4); canonical JSON is a 50-line serializer with exact byte vectors.
- A storeless, online-only client is already supported: 410 `resync`, open items, history, then
  the stream from `head` (contracts C2.5), and Positron text is fetch-on-show by design.
- Nearly every string shown is composed by the gateway and shown as it stands.
- The development gateway and its fixture fleet give a full local target with fake sessions and a
  fake Home Assistant.
- Same-origin serving from the gateway needs no CORS and no cookies, so no cross-site request
  forgery surface is added: an unsigned request does nothing.
