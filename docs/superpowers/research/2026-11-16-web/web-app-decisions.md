*Written 2026-11-16 by the coordinator (session mail-dev). The decisions the web app's design document is drafted from. "John" marks his own words or choices (rulings-2e.md, J13 to J20); "Call" marks the coordinator's, which the design states as such for him to reverse. Facts come from scope-3/web-client-recon.md and scope-3/vulcan-lan-recon.md.*

# The agent inbox web app: decisions for the design

## What John decided

- J13. One web app, the same from the phone's browser and the Mac's, replaces the native iOS, iPadOS and macOS apps: "This way we don't have to develop and debug two different things."
- J14. The host name is under `vulcan.lan`, with a certificate of his own root CA (`~/hera/vulcan-root-ca.crt`).
- J15. The client is TypeScript with a bundler.
- J16. Notifications by both paths: Home Assistant (phone and Watch, with buttons) and web push from the installed web app.
- J17. Everything before first use: full parity with what the native app did, then one switch-over.
- J18. The repository is on GitHub, private for now.
- J19. Sign-in: a device key per browser, non-exportable, paired by a link and the comparison code at hera's terminal; no prompt per use; a lost key is paired again at the terminal; device approval and revocation move to the terminal.
- J20. The native code stays on main as the reference until parity, then app/ and the native-only tooling leave main for a tagged archive branch.
- Standing from before: no Face ID per answer; nothing typed under a question other than the one shown; the gateway is packaged in nix-config before it runs for real (J9); the director's line lands only by the director's review and his word.

## Calls (the coordinator's, his to reverse)

### D1. One origin
`https://inbox.vulcan.lan`. The gateway serves the client's files and the API under that one name: the page at `/`, the API at `/v1/...` as today. No CORS, no cookies, no second origin.

### D2. The path to hera follows the existing pattern
Browser -> Vulcan's nginx (a vhost `inbox.vulcan.lan` like the other 35; certificate issued by John with `renew-certificate.sh`, the name added to the monthly renewal list; DNS record in Technitium by hand) -> hera over the LAN by `hera.lan`, verified against the Vulcan CA, as `hera-llm-proxy` does -> hera's existing root nginx (the `omlxProxy` module, which admits Vulcan by address and can publish a loopback service on a port of its own) -> the gateway on a loopback port of hera, plain HTTP.
Consequences:
- In production the gateway listens on loopback only. Its own CA, leaf, pin and two-address listeners serve the native app and go with it at the archive (J20); until then a configuration key chooses the listener mode, and the web mode is what gets packaged.
- TLS ends on Vulcan and again on hera's nginx: both are John's machines. Every request is still authenticated end to end by its device signature, which no proxy can make.
- No vhost on Vulcan has an auth layer, so the gateway's own authentication is the only gate for every LAN, Wi-Fi and tunnel client. Unsigned requests get only the static client and the pairing page.
- The signature covers the method, the raw path, the raw query and the body's digest: the proxies must pass path and query untouched (no rewriting `proxyPass`), and the runbook checks it.
- The stream is long-lived: `proxy_buffering off`, long read timeouts on both hops; an nginx reload drops it and the client reconnects with its cursor.
- The per-address rate limit sees only the proxy. It becomes a limit per device key, plus a limit on unsigned requests by the forwarded address, which is honoured only from the loopback peer.
- The development gateway stays direct: `http://127.0.0.1:7444`, where a browser grants a secure context to localhost.

### D3. Sign-in (J19) in detail
- Key: ECDSA P-256 made by WebCrypto with `extractable: false`, kept as a `CryptoKey` in IndexedDB. The server's verification of each request does not change (recon section 2).
- Pairing: `agent-inbox pair` at hera's terminal (the factor as today) prints `https://inbox.vulcan.lan/pair#<one-time code>`, the code in the fragment so that it reaches no server log or proxy, and a QR of it. The page makes the key, sends `POST /v1/pair` signed by it, shows the six-digit comparison code, and John confirms the code at the terminal with the factor, as today.
- The server accepts a new platform `web` with key storage `webcrypto` and no roster guard. A second and every further browser is approved at the terminal with the factor; revocation is at the terminal. No device approves another.
- The page asks for persistent storage (`navigator.storage.persist()`) and says plainly, in Settings, whether it was granted. A lost key means pairing again; the old entry is revoked at the terminal.
- What the native client verified by its roster key is left to the server; the web client shows the device list read-only. The design names each native check that falls away and why that is safe or what replaces it.
- Sync's build report: the web client reports the hash of the bundle it runs, which the gateway itself served. Build approval and its notices go with the native app.
- The notifier no longer requires a device of platform `ios`.

### D4. The page holds a signing key: nothing agent-written is ever markup
- No `innerHTML`, no `dangerouslySetInnerHTML`, no HTML sanitizer: text nodes and elements made by the client's own code only. Markdown is rendered by a port of the native block parser to a typed tree, then to DOM nodes. Links: `http` and `https` only, shown with their host, opened in a new tab with `noopener noreferrer`. Images in Markdown are shown as links, never fetched.
- Content-Security-Policy on every response: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'`. Also `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`. The page makes no request to any other origin: system fonts, no analytics, no CDN.
- The index is `no-cache`; assets are content-hashed and immutable.
- The dependency tree is the other way in: the smallest tree that does the job, pinned by lockfile, built in nix from the lockfile's hash, no install scripts.

### D5. The client's stack (J15)
- TypeScript in strict mode, Vite, Preact with its signals, no router or state library beyond what the client writes itself. Run-time dependencies: preact and @preact/signals, nothing else unless the design argues for it by name.
- Tests: Vitest for logic; Playwright for end-to-end in WebKit and Chromium, at a phone's and a desktop's viewport, headless, against the development gateway and its fixture fleet. No Simulator, no screen.
- The source lives in `web/` of the repository. nix builds it with `buildNpmPackage` (as `stock-trader-frontend` does) and the gateway serves the result from a directory named in its configuration.

### D6. The client's shape
- `web/src/core/`: no DOM. Wire types from the contracts; signing; the API client; the stream reader (`fetch` with a `ReadableStream`, since `EventSource` cannot set headers; the signed cursor; reconnect with backoff; the 410 resync); the stores (stream, item, chat, fleet, history); the answer flow, where the server holds the undo window and the client shows it; the outbox with the 600 s rule; drafts; opened marks; arrival holding; the key map; the Markdown block parser; ages; the display digest; the Positron memory rule.
- `web/src/ui/`: Preact components, one directory per screen.
- Layout: one column on a phone; sidebar, list and detail side by side on a wide window, as the iPad and the Mac had.
- Storage: IndexedDB for the key, drafts, the outbox and a small cache of the last sync so that the app opens on what it last showed. Never for Positron text, which is fetched on demand and dropped when the page is hidden (the existing rule).
- Where a rule is the server's (recon section 4: the undo window, one answer wins, idempotency, membership, counts, status words, nearly every shown line), the client does not re-make it.
- The port's sources of truth: the contracts and their C12 vectors, `gateway/tests/fixtures/`, and the Swift Core's tests translated for the client-only logic.

### D7. An installable web app
- A manifest (name, icons from the existing icon script, `display: standalone`, light and dark theme colours) and a service worker that caches the app's own shell (hashed assets; the index network-first) and never an API response.
- iPhone and iPad: Add to Home Screen. Mac: Safari's Add to Dock or Chrome's Install; a plain tab works too.
- The badge by the Badging API where the browser has it.
- Known and stated: on iOS a Home Screen web app keeps its own storage, apart from Safari's. Safari and the installed app are two devices, each paired.

### D8. Notifications (J16)
- Home Assistant: unchanged but for the tap target, which becomes `https://inbox.vulcan.lan/item/<tag>` and `https://inbox.vulcan.lan/stream` (the composer, the Home Assistant package's link pattern, the contract, the fake, the tests). Answering by a card's buttons needs no client and is unchanged. On the phone a tap opens the URL in the browser, not in the installed app (iOS gives no way to open a Home Screen web app from another app): stated as a limit.
- Web push: per device, turned on by John in that device's Settings (a user gesture, as browsers demand). The gateway keeps the subscription with the device, encrypts each payload to it (RFC 8291, with the `cryptography` library it already has), signs with a VAPID key whose private half is kept as the other secrets are, and sends to the push service named in the subscription, restricted to an allow-list of the known push hosts. A tap opens the item in the installed app. The notifier's limits and breaker govern both paths. Every push shows a notification (browsers revoke a subscription that pushes silently), so a withdrawal replaces the card with a short "answered" line under the same tag rather than removing it silently.
- Which device gets which path is John's setting per device: the intended use is Home Assistant for the phone and the Watch, web push for the Mac's browser.
- Not in the first version: answering from a web push notification's action buttons.

### D9. Scope and order (J17)
Everything the native app did, listed screen by screen in the design from recon section 3's table. The order of building:
- W0. Spikes that can sink a decision, each a throwaway page on the development origin or noted for John's device: a non-extractable key kept in IndexedDB and used to sign across reloads; the stream read by `fetch`; a service worker and a push subscription under the private CA on iOS (John's device row).
- W1. The gateway's web foundation: the loopback listener mode, static serving with the headers, the pairing page and the `web` platform, the per-device limits.
- W2. The client's core, the stream, the item screens and answering.
- W3. Chat.
- W4. The dashboard, session and steward detail, topics, the pane.
- W5. History, Health and Settings, the key map, the installable app and what it does offline.
- W6. Notifications: the Home Assistant link, web push.
- W7. The parity pass: every row of the native runbooks that still applies, run by Playwright against the development gateway; an acceptance run.
- W8. The archive of the native app (J20), the packaging brief brought up to date (the bundle, the loopback listener, the two nginx entries), the runbook for John.

### D10. Not goals
A native wrapper; a Watch app (Home Assistant covers it); more than one user; exposure to the public internet; reading history offline beyond the last sync's cache.

### D11. What is John's own act
The certificate for `inbox.vulcan.lan` and its place in the renewal list; the DNS record; the vhost on Vulcan and the route on hera (through the sessions that own those repositories, switched by him); pairing each browser at the terminal; installing the app to the Home Screen and the Dock; turning web push on; the device rows of the runbook (an iPhone on Wi-Fi and on the tunnel; the Watch).

## Amendments after the draft (2026-11-16)

- D4 amended: links are `https` only, as the native app had it (the drafter's objection, accepted).
- The breaker's reset is the terminal's alone, under the factor (the drafter's E10, accepted; John's to reverse).
- The drafter's calls E1 to E22 are accepted as written in the design's section 16.2.

## Calls after the builder check (2026-11-16; scope-3/builder-check.md)

- D12. A staging arrangement under its own name, `https://inbox-dev.vulcan.lan`, fronts the development gateway and its fixture fleet through the same two hops from W0 on; the nginx requests are written in W0 (staging) and W7 (production); the device rows of W7 run on staging; what only production shows (the real Home Assistant package's card and tap, the Watch, a real session) are the switch-over's own rows.
- D13. One policy, two carriers: the policy decides once; each carrier delivers and keeps its own delivery state; `notified` at the first acceptance by any carrier; an outage is a carrier's own.
- D14. A new signed read by tag, `GET /v1/items?tag=<16 hex>`, so that `/item/<tag>` resolves cold.
- D15. Several tabs are supported with four coordinations only: the outbox lock, presence as one voice, one pane poller per device, no reload of a tab with something to lose.
- D16. The design stands alone in the repository: decisions, client recon and builder check committed beside it; the lan recon's patterns as an appendix without addresses.
- D17. `history.state` holds identifiers only, never text.
