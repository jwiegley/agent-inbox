# Agent inbox, slice 1: the wire contracts

*The shapes that the gateway (Python), the app (Swift), the director's changes R1 and R2, the steward text S2 and S3, the refresh script and the Home Assistant YAML all implement, so that their plans can be written in parallel. Written 2026-11-07 from the approved design, `2026-11-07-agent-inbox-design.md` ("the design"), read whole; John approved it that afternoon: "Just do it. Implement it." John's conductor repository was read at **5c7dd70** (its `main`, merged 2026-11-07 16:04 PST; it moved from fabc5f0 through 5ec0332, e50409e and 12ddd56 while this was written, and every citation was re-checked at each move), and every conductor file cited here is byte-identical to its blob at that commit, checked from the git objects. The design cites 57d039d, and some of its `discord_qna.py` line numbers no longer hold: the claim it cites at `:720` is now `:748`, and the policy reply at `:701` is now `:729`. agent-mail's steward text was read at 2db6b87.*

**How to read it.**
- `§n` is a section of the design, and each contract cites the section it implements. `Cn` is a section of this document: C1.6 is its section 1.6, C12 its test vectors.
- **CC-n** marks a *contract call*: a shape the design leaves open (its §18, "Wire formats"), decided here. C13 lists all of them.
- The design governs this document, and John's words govern both. Where this document seems to contradict the design, the design is right and this document is wrong.
- "Must" and "never" are binding on every implementation. Everything in `code` is literal.

**Who implements what.**

| Contract | Gateway | App | R1, R2, R6, R8 | S1 to S5 | Refresh script | HA YAML |
|---|---|---|---|---|---|---|
| 0 Conventions, 1 the item, 2 sync | serves | consumes | | | | |
| 3 Calls, 4 signatures | verifies | signs | | | | |
| 5 Display digest | computes | computes | | | | |
| 6 Pairing | serves | pairs | | | | |
| 7 Home Assistant | sends, verifies | | | | | implements |
| 8 Director and stewards | calls, reads | | implement | implement | | |
| 9 Refresh | writes, reads | asks | | | implements | |
| 10 Health, 11 vocabulary | serves | shows | | | | shows (two texts) |

`tools/inbox-declare`, a script of this repository, implements C8.12's command line, its record and its spool; the gateway reads them.

## 0. Conventions

### 0.1 Transport (§12.1, §13.1)

- HTTPS with TLS 1.3 only, on two IPv4 addresses: hera's address on the home LAN and hera's address on John's WireGuard network. No other address and no IPv6.
- **CC-1. Ports.** Production listens on 7443, the development gateway on 7444. The QR code carries address and port (C6.1), so these are defaults, not constants. `/v1/ha/*` is served on the LAN listener only; the WireGuard listener answers it with 404. While `gateway.toml` holds no configuration for the notifier (C7.6), both listeners answer it with 404 `not_found`, before the body is read. In `loopback` mode (CC-76) the one listener is 127.0.0.1 at `port`, 7443 and 7444 by default as before, in plain HTTP: TLS ends at hera's nginx, the one proxy in production (C0.7; John's decision of 2026-11-18). In `loopback` mode `/v1/ha/*` is served on the one listener, and answers 404 `not_found` while the notifier has no configuration (C7.6), and to a request that a page in a browser on hera could have made (C7.3; CC-82).
- **CC-2. The TLS identity.** At first start the gateway makes a P-256 CA certificate and a P-256 leaf certificate whose subject alternative names are the two IPv4 addresses, signed by that CA. They live in `~/.local/share/agent-inbox/tls/` as `ca.pem`, `leaf.pem` and `leaf.key` (mode 0600). The CA certificate carries BasicConstraints (CA true, path length 0, marked critical), KeyUsage (keyCertSign, cRLSign) and a SubjectKeyIdentifier; the leaf carries a subject (CN=hera), an AuthorityKeyIdentifier from the CA's SubjectKeyIdentifier, its own SubjectKeyIdentifier, KeyUsage (digitalSignature), ExtendedKeyUsage (serverAuth) and the two IP SANs, and a test verifies the leaf against a TLS 1.3 loopback server with Python's strict default context, so that Python 3.13's strict default verification (`ssl.create_default_context(cafile=ca.pem)`, which Home Assistant's `rest_command` with `verify_ssl` true relies on) accepts it; a CA without KeyUsage or a leaf without an AuthorityKeyIdentifier is refused by it (amended 2026-11-07 after the Task 12 review reproduced both refusals on hera).
  - **The app pins the leaf.** The pin is the SHA-256 of the leaf's DER `SubjectPublicKeyInfo`, in lowercase hex. For P-256 that structure is the 26-byte prefix `3059301306072a8648ce3d020106082a8648ce3d030107034200` followed by the 65-byte uncompressed point, so the app can compute it from the point alone; CryptoKit's `P256.Signing.PublicKey.derRepresentation` gives the same bytes (vector P1 in C12). The app checks nothing else: no chain, name or date.
  - **Home Assistant** verifies the leaf against `ca.pem`, which John installs in its trust store; `verify_ssl: false` is not an option (§18).
  - A new leaf means pairing again.
  - **In `loopback` mode** (CC-76) no TLS identity is made and there is no pin: TLS ends at hera's nginx (CC-1), and a browser verifies the name it reached against John's root. The bullets above, on the app's pin, on Home Assistant's trust of `ca.pem` and on a new leaf, are the `addresses` mode's.
- **The development gateway** (§18) has its own state directory, `~/.local/share/agent-inbox-dev/`, its own certificate, tag key, store and roster. It serves the same API. C4.6 and C6 say what it accepts that production refuses.
- **The listener mode** (CC-76). `gateway.toml`'s `listen` is `addresses`, the default, under which everything of C0.1 stands as written, or `loopback`: one plain HTTP listener on 127.0.0.1 at `port`, with no TLS and no TLS identity, `lan` and `wg` neither required nor read. One gateway serves one mode. C0.7 says what the loopback mode serves and to whom.

### 0.2 JSON (CC-3)

- UTF-8 without a byte-order mark; `Content-Type: application/json`. Every request and response body is a JSON object.
- Keys are lowercase ASCII snake_case.
- **Every key a schema names is emitted**, with `null` for no value. Readers treat a missing key as `null` and ignore keys they do not know. A change that would break an existing reader moves the API to `/v2`; additions do not.
- Non-ASCII characters are written literally. `\u` escapes appear only for control characters and, on an event stream's `data:` lines (C2.4), for U+0085, U+2028 and U+2029, which a reader that splits text into lines by Unicode's rules would take as line ends; each escape decodes to the character it stands for.
- Enumerated values are lowercase ASCII and are listed in each table. A value outside its list is a 400 on the gateway and a decoding failure in the app, which then shows the item as "needs the pane" rather than guessing; the fleet's values follow C3.7's own rule.

### 0.3 Times and numbers (CC-4)

- **Timestamps** are strings in UTC with exactly three fractional digits and `Z`: `2026-11-07T22:20:05.123Z`, matching `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$`. RFC 9421's `created` is the one exception: integer Unix seconds (C4).
- **Numbers** are integers within ±(2^53 − 1). No floating-point number appears anywhere on the wire, the digest included. Durations are integers whose names end in `_ms` or `_s`.

### 0.4 Text (§7.4, §13.7; CC-5)

Every string the gateway serves that carries words from a session (asks, labels, descriptions, context, commands, pane text, chat text, titles) is the sanitizer's output, which guarantees:
- line endings are LF;
- no code point in U+0000–U+0008, U+000B–U+001F, U+007F–U+009F, U+00AD, U+0600–U+0605, U+061C, U+06DD, U+070F, U+0890–U+0891, U+08E2, U+180E, U+200B–U+200F, U+202A–U+202E, U+2060–U+2064, U+2066–U+206F, U+FEFF, U+FFF9–U+FFFB, U+110BD, U+110CD, U+13430–U+1343F, U+1BCA0–U+1BCA3, U+1D173–U+1D17A or U+E0000–U+E007F: every control but TAB and LF, which are kept; every code point of the general category Cf (format) in Unicode 16.0, among them the bidirectional controls, the zero-width characters, the soft hyphen, the invisible operators and the Tags; and the whole Tags block, so that no control, format character or Tag survives into a copy John makes or a line a session reads. Other marks that show nothing are kept, the combining grapheme joiner, the variation selectors and the Hangul fillers among them;
- credentials masked, keeping a value's start, end and length;
- valid UTF-8, with no lone surrogates.

The app stores and renders those strings exactly as received. It never normalizes, trims, re-wraps or re-escapes them, because the display digest (C5) is computed over them byte for byte. Text the app sends (a reply, a chat message, a condition) goes through the gateway's sanitizer of §7.4 again before it reaches any session.

### 0.5 Identifiers (§4.9; CC-6)

```
item id        qna:[0-9a-f]{12}                      a router card; a multi-question form uses its first tab's id
               chat:<session>                        one chat per agent-deck session
               stq:<steward>:<q-id>                  a steward question
               page:[0-9a-f]{32}                     a scanner page: first 32 hex of its dedupe key
               ask:<uuid>                            a declared prose poll: its declaration's id (C8.12)
               menu:<session>                        a menu the scanner missed (§4.3 row 19)
               pipe:[a-z][a-z0-9-]{0,47}:[1-9][0-9]{0,8}   a gateway notice: check and episode
<session>      [0-9a-f]{1,32}-[0-9]{1,12}            agent-deck's id, e.g. 48d63b54-1793914207
<steward>      [a-z0-9][a-z0-9-]{0,40}-steward       the conductor's name, e.g. nix-steward
<channel>      [a-z0-9](?:[a-z0-9.]|-(?!-))*         agent-mail's channel without its +, at most 64 characters, never ending in -
<q-id>         [a-z0-9][a-z0-9-]{0,40}-[1-9][0-9]{0,5}   e.g. nix-4; never reused (steward/CLAUDE.md:272)
<uuid>         [0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}
device id      [0-9a-f]{12}                          random, assigned by the gateway at pairing
key id         <device>.sig | <device>.roster | pair:[A-Za-z0-9_-]{87}
answer_id, message_id, resend_id, write_id, hold_id, request_id   <uuid>, lowercase, version 4
tag, group     [0-9a-f]{16}  (group may also be the literal "health")
nonce          [A-Za-z0-9_-]{22}                     128 random bits, base64url without padding
decision       D-[1-9][0-9]{0,5}
commit         [0-9a-f]{40}
option key     [1-9][0-9]? for a router card's numbers; [A-Z] for a steward's letters and a declared poll's
```

- A lowercase UUID is required: Swift's `UUID().uuidString` is uppercase, and the app must lowercase it. The gateway refuses an uppercase one with 400, so that one answer never has two spellings.
- Ids appear in URL paths without percent-encoding: every id alphabet above is legal in a path segment as it stands.
- **The gateway's notice checks** (`pipe:<check>:<episode>`, §8.1): `scanner-silent`, `host-<host>`, `router-drift`, `router-changed`, `refresh-failed`, `build-unapproved`, `reconcile`, `answer-unsigned`, `not-applied`, `breaker`, `roster-unseen`, `ha-down`, `ha-limit`, `ha-refused`, `ha-unsent` and `push-down`. The episode counts up from 1 for each check each time its condition newly arises.
- **The pseudo device `ha`** stands where a device id would for an answer from a notification (C7.7). It is outside the device id's alphabet, so it is never a device of the roster, and no key id names it.

### 0.6 Errors (§12.7; CC-7)

Every refusal has this body; C11 gives each code its status and its one fixed line.

```json
{"error": {"code": "item_changed", "reason": "Item changed: look again.", "args": {}, "retry_after_s": null}}
```

- `reason` is the line the app shows, composed by the gateway from C11's table, with times in hera's local zone (C11.0). The app shows it as it stands.
- `args` holds the values substituted into it (a key, a host, a time as a timestamp) for logs and tests.
- Some refusals add a top-level object beside `error`: `winner` on 409 `already_answered` (C3.1), and `notified` on `/v1/ha/answer` (C7.3). A replay is no refusal: it answers 202 (C3.1).
- Status codes: 400 malformed; 401 signature or secret; 403 key, device or source not allowed; 404 unknown; 409 a state conflict (claimed, changed, too late); 410 cursor too old; 413 too large; 422 a valid request the gateway will not carry out; 429 rate; 503 writes paused; 500 a fault, with nothing sent.

### 0.7 The web mode (CC-76 to CC-78)

With `listen = "loopback"` (C0.1) the gateway stands behind hera's own nginx and serves the web client and the API under one origin (the design of 2026-11-16, sections 4 and 5.6). In production that nginx is the one proxy: a virtual host on hera under the page's name, and no proxy on Vulcan (John's decision of 2026-11-18, which takes the place of the design's two proxies, Vulcan's nginx and then hera's). A further proxy in front of hera's nginx, on another machine, remains possible, and is what `forwarders` names.

**Configuration.** `gateway.toml` takes four keys for it, and a fifth for web push (C7.10), all at its top level. Each value is held to its form when the file is read, and one out of it is refused by the key's name, as a key that is not listed is.

| Key | Form | In production | In development | What it is for |
|---|---|---|---|---|
| `listen` | `"addresses"` or `"loopback"`. Any other value, one of another type among them: `gateway.toml: listen must be "addresses" or "loopback"` | `addresses` when absent | `addresses` when absent | the listener mode (C0.1) |
| `origin` | `https://`, a host and an optional port, and nothing else: no user, path, query or final slash. The host is lowercase labels, each 1 to 63 characters of `[a-z0-9]` with `-` only inside it, a dot between each two, 253 characters at most; the port is 1 to 65535, and never 443, the scheme's own: a browser's `location.origin` does not spell that port, and a pairing names the origin exactly (C6.2), so an origin written with it could pair no browser. The development gateway takes its own loopback origin too, `http://127.0.0.1:<port>` with its own `port`, which at port 80 is `http://127.0.0.1`, for the same reason. An origin that would be taken but for its scheme's own port, `https://host:443` or the loopback origin written `http://127.0.0.1:80`: `gateway.toml: origin must be written without its port, the scheme's own, which no browser spells`. Anything else: `gateway.toml: origin must be of the form https://host[:port]` | required | `http://127.0.0.1:<port>` when absent | the page's origin: where printed links point, and the first of the origins that a pairing may name. Production takes that one alone; the development gateway takes its loopback origin beside it, where that is another |
| `web_root` | text that names an absolute path once a leading `~` is expanded. Anything else: `gateway.toml: web_root must be an absolute path`. Nothing of the directory is read when the file is | required | the checkout's `web/dist` when absent | the directory that holds the web client's built bundle |
| `forwarders` | a list of IPv4 addresses, each a text in its canonical spelling, unicast as `lan` and `wg` are, and named once: none to 4 of them, in production and in development alike. Anything else: `gateway.toml: forwarders must be a list of none to 4 IPv4 addresses, each once` | required, and the empty list, `forwarders = []`, where hera's nginx is the one proxy, as it is by John's decision of 2026-11-18 | the empty list when absent | the addresses, as hera sees them, of the proxies that stand before hera's own nginx, where there is any: what a forwarded address is read against |
| `push_contact` | text: a `mailto:` or an `https:` address of at most 254 characters, which is `mailto:` and one `@` with printable ASCII characters, none a space, on each side of it, or `https://` and at least one such character. Anything else: `gateway.toml: push_contact must be a mailto: or an https: address of at most 254 characters`, which never says the value | optional | optional | the address that the push services see as the VAPID `sub` (CC-87); with it web push is configured (C7.10) |

`origin`, `web_root` and `forwarders` stand only with `listen = "loopback"`. Under `addresses` the first of them that the file holds, in that order, is refused: `gateway.toml: <key> stands only with listen = "loopback"`. Under `loopback` production requires all three, and the first one absent, in that order, is refused: `gateway.toml: <key> is required with listen = "loopback"`. `forwarders` is required there though its value may be the empty list, so that `forwarders = []` is written on purpose and never the result of a line left out. Under `loopback` whatever the file holds for `lan` and `wg` is not looked at. `push_contact` stands only with `listen = "loopback"` too, since only a web device subscribes: under `addresses` it is refused after those three, by the same line, and under `loopback` neither environment requires it.

**The listener's own authority** (CC-76). In `loopback` mode the gateway serves a request only under the name of the listener itself. The request's one `Host` header must be exactly `127.0.0.1:<port>` or `localhost:<port>`, `<port>` the port the gateway listens on, or at port 80 either of the two names bare, compared once lower-cased; and where the request target is an absolute one, it must be an `http://` target whose authority is one of the same. Every other request is answered 404 `not_found`, whatever it asks for, as the first thing the caps do (C3.1): before the sizes, the limits by address, the reading of the forwarded address and its log line, the static routes, the signature check and the answer intake (C7.3). So nothing is counted for it, nothing of its body is read, no nonce is spent, no strike is taken, and health's `proxy` stays as it was. Refused so are another port, a trailing dot, `[::1]`, `0.0.0.0` and every other address, every name, the page's own among them, an empty `Host`, a request with none, and any target that is neither a path nor such an `http://` one; a request of HTTP/1.1 with no `Host` header, or with two, does not reach the gateway at all, aiohttp's parser answering it with its own bare 400 (the residue, below).

hera's nginx sets `Host` to that authority, `127.0.0.1:<port>`, on every request it hands on, and whatever opens the gateway directly sends it: a browser on hera, a test, `dev-fleet tap` and the fake Home Assistant (C4.6). What the rule stops is a page served under a plain `http` name that its own resolver points at 127.0.0.1. That page is of one origin with the listener in its browser's eyes, so the browser sends no `Sec-Fetch-Site` with its requests and lets it write any header, `X-Forwarded-For` among them, and it could ask for every unsigned path under its own name; but the `Host` its browser sends is the page's name, and no page writes that header. In `addresses` mode `Host` is not read.

**The client's address** (CC-77). Behind hera's nginx the peer of every request is that nginx, on 127.0.0.1, and says nothing of who asked. The gateway reads the client's address from the header `X-Forwarded-For`, and from its end: hera's nginx appends the address of its own peer to what it was handed, or sets the header to that address alone, so the last entry is hera's word on who reached it, which no client can write. In production hera's nginx is the one proxy (John's decision of 2026-11-18): `forwarders` is empty, the last entry is the client, and whatever stands before it is the client's own text and is not read. Where a further proxy stands in front of hera's nginx, one that `forwarders` names, that proxy sets the header to the address of its own peer, replacing any that the client sent, and hera's nginx appends the proxy's: the entry before the last is then that proxy's word where the last is the proxy, and nothing further from the end is read. The rules, in order:

1. **The peer.** Where a request's peer is no address of 127.0.0.0/8, the client's address is the peer's, and the header is not read. In `addresses` mode the header is never read: the client's address is the peer's, as before.
2. **No header.** With no `X-Forwarded-For` line, the client's address is the peer's.
3. **One list.** The header's lines are one list: joined in the order received and split at commas, each entry without the spaces and tabs around it.
4. **The end decides.** Where the last entry is an address of `forwarders` and another entry stands before it, the client is that entry before it, which the proxy of that address set. Otherwise the client is the last entry: with `forwarders` empty, every client, whatever list it sent; and with a proxy named, a peer that reached hera's nginx without that proxy, whatever list it sent, or the proxy itself.
5. **An address.** The entry chosen, and in rule 4 the last entry, are each read as an address, IPv4 or IPv6, and the client's address is the chosen one's canonical text, so `2001:DB8::1` is `2001:db8::1`. An IPv4-mapped IPv6 entry, `::ffff:192.168.1.2` however it is spelt, is read as the IPv4 address it maps, `192.168.1.2`, for the client and for the comparison with `forwarders` alike: a proxy that listens on both families writes an IPv4 peer so. An entry with a zone, `fe80::1%en0`, is no address. Where either entry is no address, the client's address is the peer's.

The limits before authentication (C3.1), the rate and the bodies in flight, are by this address, and so is the answer intake's source check, H2 (C7.3). The limits count an IPv6 client by its /64, as `2001:db8:1:2::/64`, since one machine holds every address of its /64 and would otherwise take a full bucket with each; an IPv4 client, and a peer, by the address itself. H2 compares the address whole. A request that carried no forwarded address, rule 2's, is in development the direct way in, a browser on hera at the gateway's loopback origin. In production hera's nginx sends none such, alone or behind a further proxy: at the first one the gateway logs `proxy.no_forwarded_address`, once and with no field, and health's `proxy` reads `no_forwarded_address` until the next start (C10.1). Two kinds of request that carried none are not such a one: neither is logged and each leaves `proxy` as it was, since a page in a browser on hera can send it at will and it says nothing of hera's nginx. The first carries a `Sec-Fetch-Site` header, whatever its value and whatever it asks for, and no `Origin` that is the gateway's own (below): a browser sets `Sec-Fetch-Site` itself on every request it makes to a loopback address and no page can take it off (C7.3), so with no forwarded address it is a browser on hera speaking for itself, and it is answered as it would be otherwise and limited by its peer's address. The second is one of Home Assistant's calls, `/v1/ha/*`: in production it is answered 404 `not_found` before any check of the intake's (C7.3). Two requests turn `proxy` as before. One carries neither mark: a hop that dropped the header hands on just that from a client that is no browser, `curl` through the name among them. The other is a browser's whose one `Origin` header is `gateway.toml`'s `origin`, byte for byte, in the one spelling that the key's form allows; two `Origin` lines, `null` and any other value are no match. A browser writes that header itself, on every POST, a page under another origin cannot send that value, and the client's page may call nothing but its own origin (`connect-src 'self'`, below), so such a request came through hera's nginx whatever it lacks. So a hop that dropped `X-Forwarded-For` shows at the client's first request that carries its own `Origin`, its POSTs, a pairing's among them. Two residues. A browser's GET carries no `Origin` to its own origin, so through such a hop a GET alone shows nothing. And a page in a browser that sends no `Sec-Fetch-Site` can still turn `proxy` until the next start; nothing else follows from it. A request that rule 5 gives its peer's address did carry a header, and is none of these.

What this does not stop: a process on hera. It connects to the loopback listener as hera's nginx does and writes the header as it likes, so it is whatever client it names. Nor, where `forwarders` names one, a process on a machine that it names: it connects to hera's nginx as that machine's proxy does, with a list of its own, hera's nginx appends the machine's address to that list, and the entry before the last, which the process wrote, is read as the client. So the limits by address and H2 stop the machines of the LAN other than hera and the forwarders, not a process on hera or on a forwarder's machine. With `forwarders` empty, as in production, there is no forwarder's machine, and what is not stopped is a process on hera alone. An address names a machine and no process of it, there as in `addresses` mode: every process on Home Assistant's machine comes to hera's nginx from `ha_host` (C7.3).

**Static routes** (CC-78). In `loopback` mode the gateway serves the web client's built bundle, the directory that `web_root` names, by thirteen routes, each explicit (the design of 2026-11-16, 5.6 rows 3 and 4, and 12.2):

| Path | File of the bundle | `Content-Type` | `Cache-Control` |
|---|---|---|---|
| `/` | `index.html` | `text/html; charset=utf-8` | `no-cache` |
| `/stream` | `index.html` | `text/html; charset=utf-8` | `no-cache` |
| `/item/{tag}` | `index.html` | `text/html; charset=utf-8` | `no-cache` |
| `/history` | `index.html` | `text/html; charset=utf-8` | `no-cache` |
| `/fleet` | `index.html` | `text/html; charset=utf-8` | `no-cache` |
| `/health` | `index.html` | `text/html; charset=utf-8` | `no-cache` |
| `/settings` | `index.html` | `text/html; charset=utf-8` | `no-cache` |
| `/pair` | `index.html` | `text/html; charset=utf-8` | `no-cache` |
| `/assets/{file}` | `assets/<file>` | by the file's extension, below | `public, max-age=31536000, immutable` |
| `/sw.js` | `sw.js` | `text/javascript; charset=utf-8` | `no-cache` |
| `/manifest.webmanifest` | `manifest.webmanifest` | `application/manifest+json` | `no-cache` |
| `/build.json` | `build.json` | `application/json` | `no-cache` |
| `/icons/{file}` | `icons/<file>` | by the file's extension, below | `no-cache` |

- **The names.** `{tag}` is 16 lowercase hex characters, a tag's form (C7.1), and `{file}` is a file's name, `[A-Za-z0-9][A-Za-z0-9._-]{0,127}`. Both are the routes' own patterns, so a path out of them, `/item/0123456789ABCDEF` or `/assets/sub/app.js`, is none of the thirteen. A query is not read: `/pair?x=1` is `/pair`.
- **The types** are fixed by extension: `.html` is `text/html; charset=utf-8`, `.js` `text/javascript; charset=utf-8`, `.css` `text/css; charset=utf-8`, `.json` `application/json`, `.webmanifest` `application/manifest+json` and `.png` `image/png`. A name of any other extension is not served. It is the name asked for that is judged, the entry's as its directory lists it: where an entry of `assets/` or `icons/` is a link to another file under the bundle's root, that file's bytes are served under the entry's name and by the entry's type, whatever the file's own name and extension are; a link that leaves the root is not served (below).
- **Unsigned, to GET alone, and only in `loopback` mode.** A GET that one of the thirteen takes passes with no signature (C3.1): the page must load before its key can sign anything. It is told by the canonical path of the route that took the request, as `/v1/ha/*` is, and never by how the path is spelt. No route takes HEAD or any other method. In `addresses` mode none of the thirteen is registered and no bundle is read. The caps before authentication (C3.1) count a static request by its client's address as they count any other.
- **No catch-all.** No directory is served as one, and no route takes a path that the table does not list. Every other path, `/index.html`, `/assets/` and a path that only resembles one of these among them, and every other method on one of the thirteen, is a call of C3.1: unsigned it is 401 `signature_missing`. A route's file that the bundle does not serve is 404 `not_found`, in C0.6's body.
- **What a bundle serves.** `index.html`, `sw.js`, `manifest.webmanifest` and `build.json` at its root, and each entry directly under `assets/` and `icons/` whose name is a file's name whole, as above, and ends in one of the six extensions. A file is read only where each part of its path is spelt exactly as the listing of its directory spells an entry, whatever the file system makes of case (hera's matches a name without regard to it), and where its path, resolved, lies under the bundle's resolved root and is a regular file. So `/assets/APP.js` is 404 `not_found` beside a file `app.js`, in development as in production. Anything else is not served and is no error: a link that leaves the root, a directory, a subdirectory's file, a name out of form (a dotfile), a type not listed (a source map).
- **`build.json`** is a JSON object, in UTF-8, `{"bundle": <text>, "files": [<path>]}`: `bundle` is the bundle's id, 64 lowercase hex characters, and `files` is a list of texts, each a path as a browser asks for it, beginning with `/`, that names a file the bundle serves, as `/assets/<name>`, `/icons/<name>` or `/manifest.webmanifest`, and by no other path: the page, the worker and `build.json` itself are not listed, and `/index.html` is no path at all, the page being served at `/`. It is served as it stands.
- **Production** reads the bundle once, whole, into memory, when the app is built, before anything of a stop is recovered and before a listener is bound, and serves from memory: a file written afterwards is not served until the next start. The start is refused where the bundle is not whole: `web_root` is no directory; one of the four root files is not served; `build.json` is out of its form; or a path of its `files` is `/index.html`, `build.json: files[<n>] is /index.html, which no route serves: the page is served at /`, is none of the three forms above, `build.json: files[<n>] is not /assets/<name>, /icons/<name> or /manifest.webmanifest`, or, its leading `/` dropped, names no file the bundle serves. So every path that `files` lists is one the gateway answers 200. The fault names the file, or `build.json`'s key and the path's place in the list, and never anything a file holds.
- **Development** reads nothing at its start and looks each file up as it is asked, by the same rule, so that a build that is watched shows at the next reload; a file that is not there is 404 `not_found`. It reads `build.json`'s `bundle` again whenever the file's size or modification time has changed, and has none while the file is out of its form.

**Headers** (CC-78). In `loopback` mode every response that the gateway prepares carries the page's five security headers, each with exactly this value, set as the response is prepared and over whatever its handler set (the design of 2026-11-16, 5.6 row 5 and 6.1's P4 and P6): a static file's, a call's, a refusal's of every status, and the stream's, before its first byte (C2.4).

| Header | Value |
|---|---|
| `Content-Security-Policy` | `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types inbox` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` |

- **`Strict-Transport-Security: max-age=31536000`** goes with a response where both hold, and with no other: `origin` is an `https` one, and the request carried an `X-Forwarded-For` header, so came through hera's nginx, which ends TLS. A request that reached the loopback listener itself, a browser's on hera, gets none, and so does every request of a development gateway whose `origin` is its loopback one.
- **`Cache-Control`.** A static route's 200 keeps the rule of the table above: `public, max-age=31536000, immutable` for a file of `assets/` and `no-cache` for every other. Every other response is `no-store`: every response of `/v1/`, the stream's among them, and every refusal, a static route's 404 `not_found` and the 401 `signature_missing` of a path that no route takes included.
- **The stream.** A response of `text/event-stream` carries `X-Accel-Buffering: no`, so that no proxy holds a frame back (C2.4).
- **No `Server` header.** The gateway sends none on any of these responses: aiohttp's own, which names Python's version and aiohttp's, is taken out, so that the page's origin names no version.
- **No proxy adds one.** hera's nginx adds no header to a response, and neither does a further proxy in front of it (no `add_header`; the design's section 4), so one place sets the policy.
- **`addresses` mode** sends none of the five, no `Strict-Transport-Security` and no `X-Accel-Buffering`, sets no `Cache-Control` but its handlers' own, and keeps aiohttp's `Server` header: it answers as it did.
- **The residue.** The headers are set on every response that the app prepares. A request that aiohttp's own parser refuses never reaches the app: one that is not HTTP at all, one whose request line, with its URL, or one of whose headers is past the parser's own size limit, 8,190 bytes each, and one of HTTP/1.1 that carries no `Host` header, or two. aiohttp's protocol code answers each with a bare 400 of its own, in plain text, with none of the headers above and with aiohttp's `Server` line. Behind nginx such a request does not arrive: each hop answers a request that is not HTTP, and one past its own buffers, itself. One case is reasoned from nginx's defaults and not measured: a header just within a hop's limit that the hops' own appends to `X-Forwarded-For` carry past aiohttp's.

## 1. The item (§4)

### 1.1 Fields (§4.2; CC-8)

| Field | Type | Null | Values and rule | § |
|---|---|---|---|---|
| `id` | string | no | C0.5 | 4.9 |
| `seq` | int | no | seq of the event that carries this snapshot, the item's last change | 4.2, 12.6 |
| `rev` | int | no | from 1, +1 on every change to the item, its context included | 4.2 |
| `kind` | string | no | `poll`, `yesno`, `chat`, `notice` | 4.1 |
| `source` | string | no | C1.3 | 4.2, 4.3 |
| `shape` | string | no | `derived`; `declared` for an `ask:` item, and for a card or a chat while a declaration decorates it (C8.12) | 4.2 |
| `positron` | bool | no | the session is in agent-deck's Positron group or on a Positron-only host, or the gateway cannot tell | 13.13 |
| `withheld` | bool | no | `true` in every form from which the text set of C1.6 was removed | 13.13 |
| `asker` | Asker | no | C1.2 | 4.2 |
| `since` | timestamp | no | when it last began waiting on John: detection for a question (the router row's `created`), the agent's latest message for a chat; the sort key | 4.2 |
| `ask` | string | yes | the question verbatim; a notice's text; `null` when withheld or when a chat has no open question | 4.2 |
| `context` | string | yes | everything else the asker wrote, whole; for a router card of a Claude menu or form review, the agent's latest message above the menu as its pane shows it, at most the 40 lines above the menu's block, else the router's own capture of the menu (`body`, C8.1); for a gateway notice, its detail where it has one (C9.3, C9.4). Only in `GET /v1/items/{id}`; `null` in every other form | 4.2, 12.6 |
| `context_format` | string | yes | `markdown` (the transcript's last response), `pane` (pane text, monospaced), `plain` | 6.2 |
| `options` | [Option] | yes | in the producer's order; `[]` for a chat or notice; `null` when withheld | 4.2, 6.2 |
| `escapes` | Escapes | no | C1.2 | 6.4 |
| `blocking` | Blocking | no | C1.2 | 4.5 |
| `time_sensitive` | TimeSensitive | no | C1.2 | 4.5 |
| `deadline` | timestamp | yes | when the asker acts alone | 4.6 |
| `default` | Default | yes | what it does then; with `deadline` also `null`, the line reads "No deadline. The session waits."; `null` when withheld | 4.6 |
| `risk` | Risk | no | C1.2 | 4.6 |
| `command` | Command | yes | a permission dialog's command | 4.2 |
| `fingerprint` | string | yes | the router's form fingerprint (64 hex), or the discussion id a chat is bound to | 4.2 |
| `display_digest` | string | no | 64 lowercase hex, C5; present even when withheld | 4.9 |
| `native` | Native | no | C1.2 | 4.2 |
| `form` | Form | yes | a multi-question form | 4.3 row 12, 6.11 |
| `chat` | Chat | yes | set when `kind` is `chat` | 7 |
| `state` | string | no | C1.4 | 4.7 |
| `stream` | string | yes | `blocking`, `rest`, or `null` when not in the unread stream; the gateway decides | 5.1 |
| `reason` | Reason | yes | why it left the unread stream, C1.5 | 4.7 |
| `answer` | Answer | yes | the latest answer given in the app or from a notification (C7.3), with its receipt, kept when another surface then decides the item; `null` when none was given in either. It never carries the winner of an item decided elsewhere, which travels in `reason` and in C3.1's 409 | 4.2, 12.5 |
| `marks` | Marks | no | C1.2 | 5.2 |
| `notice_action` | string | yes | `review-router` or `review-builds` on the notices of §12.1 and §14.3 | 12.1 |
| `tag` | string | no | C7.1 | 4.9 |
| `notified` | Notified | yes | the item's notification, through Home Assistant or by web push (C1.2, C7.5); `null` until one is sent for it or it joins the summary (C7.8) | 4.2, 9 |

- `stream` is authoritative (CC-8). The app draws the unread stream from the items whose `stream` is not `null`, in two runs, oldest `since` first, and the history from the others. It never derives membership from `state`.
- The unread count, the badge and the run counts come from `counts` (C2.6), never from the app's own arithmetic.
- **CC-12.** "Changed · Show new version" (§6.8) fires when a snapshot arrives whose `display_digest` differs from the one on screen, not on every `rev`.

### 1.2 Sub-objects

**Asker** (§4.2)

| Field | Type | Null | Rule |
|---|---|---|---|
| `session_id` | string | yes | agent-deck's id; `null` for the gateway's own notices |
| `title` | string | yes | as shown: a steward under its own name (`nix-steward`), others by session title; `null` when withheld |
| `tool` | string | yes | `claude`, `codex`, `pi` |
| `host` | string | no | `hera` for the scanner's `local/` locations, else the remote's name |
| `group` | string | yes | agent-deck's group |
| `conductor` | string | yes | the conductor's name when the asker is one |
| `steward` | string | yes | the steward's name for a steward question |
| `topic` | string | yes | that steward's channel without its `+` |

**Option** (§4.2, §6.2; CC-8)

| Field | Type | Null | Rule |
|---|---|---|---|
| `key` | string | no | the router's number, a steward's letter, or a declared poll's letter |
| `label` | string | yes | as shown: a Claude label from the transcript with its "(Recommended)" suffix stripped; `null` when withheld |
| `description` | string | yes | the whole description; the panel shows its first line, the scrolling Options block all of it. A steward's option takes its consequence from the question's record (C8.11), and a declared poll's option the consequence it declared (C8.12) |
| `recommended` | bool | no | marked ★, never moved |
| `enabled` | bool | no | `false` for an option the router cannot type, such as one its `CUSTOM_CHOICE` pattern matches (`discord_qna.py:21-22`), and for every option of a steward question whose steward has not read S2 and S3 |
| `disabled_reason` | string | yes | the line shown, from C11 |

The escapes ("Type something.", "Chat about this", Pi's "Continue chatting") are never options (§4.1); they become `escapes`. A permission dialog's always-allow option ("Yes, and don't ask again …") is neither an option nor an escape. The gateway holds its own check, whatever the snapshot's `one_time` says: it drops any option of a `permission` card whose label, normalized as C8.2 normalizes a label, begins `Yes, and don't ask again`, read as the snapshot holds it or sanitized as it is served. The first reading is the router's own rule for the row (C8.8) and how every label of J7's `PERSISTENT_CHOICE` begins, so that the gateway's check catches at least what the router's does: other words after those, a label wrapped over two lines, and words parted by a control character that the normalization takes as white space; the second adds a label that differs only by a code point the sanitizer removes. It logs `router.bug`, and marks the card `needs_pane`. The answer call refuses such a key 422 `invalid_choice` before the hold, and R8 refuses it again in code (C8.8).

**Escapes** (§6.4): an object with keys `reply`, `chat`, `more` and `drop`, each `null` when the form does not offer it, else an Escape:

| Field | Type | Null | Values |
|---|---|---|---|
| `enabled` | bool | no | |
| `via` | string | yes | reply: `router-text` (R6), `discussion` (R5), `steward-condition`; chat: `router-chat` (R6), `discussion`, `conductor` (the gateway's direct route, C8.6), `no-then-chat` (R8); more, drop: `conductor` |
| `reason` | string | yes | why it is disabled, from C11 ("Needs the pane for now") |

Which escapes an item carries, and when each is enabled (CC-45, CC-48):
- **`reply` via `router-text`**: a `qna:` card of a Claude menu, a form's tab included, whose transcript join holds (§4.9), that is no multi-select menu, and whose snapshot marks a "Type something." row (C8.1's `escapes.text`), while the approved copy carries R6 (C8.9). The text goes into that row (C3.3, C8.8).
- **`reply` via `steward-condition`**: a steward question, disabled until its steward has read S2 and S3. Its condition travels on the answer call (CC-19).
- **`reply` via `discussion`**: no item carries it. A prose question is its session's chat (C1.3), and the chat's composer takes John's text.
- **`chat` via `router-chat`**: a card that qualifies for `router-text` and whose snapshot marks a "Chat about this" row, or a Pi goal draft whose snapshot marks its "Continue chatting" row (`escapes.chat`), while the copy carries R6. It is a held write (C3.3).
- **`chat` via `no-then-chat`**: a `qna:` card of a permission dialog whose snapshot marks its one-time Yes and No (C8.1's `one_time`), while the copy carries R8's one-time answers (`r8`) and its `no-then-chat` op (`no_then_chat`, C8.9), each a marker of its own. It is a held write that carries John's text (C3.3). A copy with `r8` alone, the director's landing candidate, answers the dialog's one-time Yes and No and serves this Chat disabled.
- **`chat` via `discussion`**: an item whose session's chat holds an active discussion binding, and that chat itself.
- **`chat` via `conductor`**: a steward question (its steward's chat); a prose yes/no card; an `ask:` item (C8.12); a notice whose session the catalog lists; and a `chat:` item whose route is `conductor`. It types nothing.
- **`more` and `drop` via `conductor`**: a steward question, `drop` disabled until its steward has read S2 and S3.

Where an item qualifies for more than one `chat` via, the first of these is served: `router-chat` or `no-then-chat` (the item's own menu or dialog), then `discussion` (an active binding of its session's chat), then `conductor` (the direct route). The order says where a chat's messages go, and one message is carried otherwise than its chat's via says: in a chat served via `discussion`, John's reply under a message that the director does not hold is typed by the direct route (C3.4, CC-75), the via and the chat's `route` staying as they are. A chat that any call makes, `POST /v1/chats` (C3.4) or Chat on an item (C3.3), takes the Chat table's `route` rule below, `discussion`, else `conductor`, else `pane`, whichever call made it.

`reply` via `router-text`, and `chat` via `router-chat` or `no-then-chat`, are served only while the item is `open`, or `refused` or `uncertain` in its run, and its router row is `pending`; an item `held`, `sending` or `awaiting_confirmation` keeps the escapes it had. An `uncertain` item is served them by that rule and takes neither all the same: a Reply or a held Chat to it is 409 `already_answered` (C3.3), its winner the answer whose outcome is unknown, since that answer's key or text may have been entered and one answer wins (C3.1), for as long as the item stays `uncertain`. Once the item leaves these, answered or closed, its `reply` is `null`, and its `chat` is the session's chat, unheld, via `discussion` or `conductor` by the order above while the catalog lists the session, else present and disabled with `Needs the pane for now`. So the history's Chat (§6.6) never places a held Chat on a menu or a dialog that is gone. An item that comes back into its run after such a close, by Mark unread or by Mark read's return (§4.7), does not take back at once the escapes it had before: its Reply and its Chat, where it has them, are present and disabled, with `Needs the pane for now`, until the gateway next shapes the item from its source, which a tick of its engine does within seconds for a card or a steward question, and for a page once a pass of the scanner still shows it. An `ask:` item has no Reply to take back, so its `reply` stays `null`; its Chat is present and disabled until the next tick that judges its declaration, which serves it again as its session's chat, unheld, by the order above, and does so at each tick while the item is `open`, so that the Chat follows the session's binding.

An escape that the form offers and no route carries is present and disabled, with `via` `null` and the reason `Needs the pane for now`: a menu's while the copy lacks R6 or the card's join fails, a permission dialog's `chat` while the copy lacks R8's one-time answers (`r8`) or its `no-then-chat` op (`no_then_chat`, C8.9), or the snapshot marks no one-time options, a Pi or Codex questionnaire's, a review step's, and those of a `page:` or `menu:` item of a menu or a permission dialog, which no router row carries. A permission dialog's `reply`, a prose yes/no card's and an `ask:` item's are `null`, since their text goes by Chat. A `chat:` item has `chat` only.

**Blocking**: `value` (bool); `how`: `modal`, `steward-items`, `steward-record`, `declared` or `null`; `blocks`: the number of items it blocks, or `null` (§4.5). `steward-record` is a steward question whose record names the items it blocks (C8.11), and `declared` an `ask:` item or a chat that a declaration says blocks (C8.12); a card's stays `modal`.

**TimeSensitive**: `value` (bool); `how`: `declared`, `steward-record`, `health` or `null`: `declared` by a declaration (C8.12), `steward-record` by a steward's record (C8.11), `health` for the gateway's own notices (§4.5). Until a steward has read S1 and a session runs `inbox-declare`, only `health` occurs.

**Default**: `text`, the default's own words as written (`hold`); `by_text`, the deadline cell as the asker wrote it (`17:00Z`), shown in place of a formatted `deadline` (§4.6). The whole object is `null` when withheld (C1.6).

**Risk** (§4.6): `level`: `routine`, `risky` or `protected`; `rule`: the rule that set the level, `null` when routine; `context_word`: an action word found only in the context, shown as "Context mentions push", or `null`. Rule ids: `permission-dialog`, `prose-yesno`, `declared-risky`, `declared-protected`, `steward-protected`, `steward-protection-unparsed`, and `vocab:<entry>` for a word of the narrowed vocabulary found in the ask, an option, or the command (`vocab:git push`, `vocab:rm -rf`). `rule` and `context_word` are `null` when withheld; `level` never is.

**Command**: `text`, the command verbatim, both ends intact; `warning`, the dialog's warning or `null`; `clipped` (bool), shown "command clipped" (§4.3 row 8).

**Native** (§4.2)

| Field | Type | Null | From |
|---|---|---|---|
| `router_id` | string | yes | `questions.id`; for a form, the current step's tab |
| `router_status` | string | yes | `questions.status` as last read (C8.1) |
| `question_index` | int | yes | the question's 0-based index in its AskUserQuestion `questions`; the review step's index is the number of questions; 0 for a router card that is no form |
| `tool_use_id` | string | yes | Claude's, from `thread_transcript.py`'s `pending_questions` |
| `steward`, `q_id` | string | yes | a steward question's |
| `discussion_ids` | [string] | no | a chat's bindings, oldest first; `[]` otherwise |
| `request_id` | string | yes | the discussion's native request |
| `dedupe_key` | string | yes | the scanner's whole key, 64 hex, for a page; for a chat, the key of the newest prose question that the scanner paged into it (CC-9) |
| `location` | string | yes | the scanner's `where`, `local/ares-pipeline`; `null` when withheld, since it holds the title |
| `kind` | string | yes | a page's kind as the scanner paged it: `question`, `stall`, `steward`, `held` (a key the scanner withheld, C8.10) or `error`; `question` too on a chat while its newest agent message is a prose question that the scanner paged (CC-9), `null` again once the session's next message joins the chat, and on an `ask:` item that a prose question's page joined (C8.12); `null` for every other item |

**Form** (§6.11): `step` (1-based), `steps` (the questions plus the review), `review` (bool). `ask`, `options` and `native.router_id` describe the current step; only it can be answered.

**Chat** (§7)

| Field | Type | Null | Rule |
|---|---|---|---|
| `session_id` | string | no | |
| `route` | string | no | `discussion` while the chat holds an active discussion binding (the bridge's worker delivers); else `conductor`, the gateway's direct route (C8.6), while the catalog lists the session; else `pane` (no text path: "needs the pane"). It is the chat's route, by which its messages go but one: in a chat whose route is `discussion`, while the approved copy carries the handover (C8.9), a message that John writes under a message the director does not hold, that message being the chat's newest agent message when the gateway accepts his, goes by the direct route, under that route's own checks, as in a session with no discussion (C3.4, CC-75; John's decision of 2026-11-15). The chat's `route` and `binding` do not move for it |
| `binding` | string | yes | the newest active discussion id, where John's message goes; `null` on the direct route. A discussion binds in state `opening` or `active`, and in `new` only while the director moves it from the main channel to a thread (C8.3, "A discussion moved to a thread") |
| `turn` | string | no | `agent` (dimmed, "waiting on agent"; Next passes over it) or `john` |
| `parked` | bool | no | Done for now with a turn of John's unfinished (§7.3) |
| `live_line` | string | yes | agent-deck's `substate_detail` while the agent works; `null` when withheld |
| `quick_replies` | [string] | no | `["Yes", "No"]` when the newest agent message's ask passes the loose rule of §7.2, else `[]`; `[]` when withheld |
| `last_agent_at` | timestamp | yes | |

**Answer** (§4.2, §12.5)

| Field | Type | Null | Values |
|---|---|---|---|
| `answer_id` | string | yes | the device's (for a Reply or a held Chat, its `message_id`), or the gateway's for an answer from Home Assistant |
| `by` | string | no | `app`, `ha`, `discord`, `pane`, `policy`, `steward-default`, `worker`, `unknown` |
| `device_id` | string | yes | for `app` |
| `via` | string | yes | `iphone` or `watch`, for `ha` |
| `path` | string | yes | `screen`, `swipe`, `keyboard`, `text` (a Reply), `chat` (a held Chat), `notification`, `watch` |
| `choice` | string | yes | an option key; for a Reply or a held Chat, the number of the row the router chooses, as the router row's snapshot marks it at acceptance (C3.3) |
| `condition`, `text` | string | yes | a steward's condition, a reply's text or a No, then chat's; `null` when withheld |
| `given_at` | timestamp | no | the tap, by the device's clock; for an answer from Home Assistant, its arrival at the gateway; for a Reply or a held Chat, whose bodies carry none, the gateway's acceptance (C3.3) |
| `hold_id`, `due_at` | | yes | while held |
| `receipt` | Receipt | no | |
| `decision` | string | yes | the steward's `D-n` once known |

**Receipt** (§6.5, §12.5): `state`, `code`, `text`, `at`. `state` moves `accepted` (answers from Home Assistant, which are not held), `held`, `sending`, then one of `recorded`, `awaiting_confirmation`, `unconfirmed`, `uncertain`, `refused`, `sent` (a steward answer typed, not yet applied), `applied`, `not_applied`, `dropped` (the hold dropped it) or `cancelled` (undone). `code` and `text` come from C11.2.

**Marks** (§5.2): `needs_pane` (the reason line, or `null`), `still_open` (a steward's 4-hour re-page), `reread_at` (timestamp or `null`; UX-15), `rereading` ("Changed in the pane: re-reading", after a refusal while the question is open), `returned` (back after Mark read, 4 hours on). The other marks come from other fields: `!` from `risk`, the clock from `deadline`, `time-sensitive` from `time_sensitive`, `Check` from state `uncertain`, `Not applied` from state `not_applied`, `waiting on agent` from `chat.turn`; `queued` is the device's own.

**Notified** (§9; C7.5): `level` (`passive`, `active`, `time-sensitive`; `null` for an item that only joined the summary), `buttons` (the kinds and keys sent, such as `["A", "B", "later", "open"]`), `first_at`, `last_at`, `count`, `result` (`sent`, `failed`, `replaced`, `cleared`, `summarized`, `pushed`), `cleared_at`. C7.5 says when each is set. The nonces' hashes stay on hera (CC-8).

### 1.3 Kinds, sources and ids (§4.1, §4.3; CC-9)

| `source` | `kind` | Id | §4.3 rows |
|---|---|---|---|
| `menu` | `poll`, or `yesno` with exactly two real options, one affirming and one refusing | `qna:`; `menu:` for a missed menu; `page:` for a menu that the scanner paged and the router could not drive | 1, 3, 12, 13, 19 |
| `review` | `yesno` (Submit answers, Cancel) | `qna:` | 2 |
| `goal-draft` | `yesno` (Confirm, Cancel) | `qna:` | 4 |
| `prose-yesno` | `yesno` | `qna:` | 5 |
| `permission` | `yesno` | `qna:`; `page:` for a dialog that the scanner paged and the router did not register | 6 (state `policy`, history only), 7, 8 |
| `steward` | `poll` with letters | `stq:` | 11 |
| `discussion` | `chat` | `chat:` | 9 |
| `conductor` | `chat` by the direct route: with a conductor or steward, with any other session John opened (§7.8), and a prose question's | `chat:` | 10; none for the rest (§7.8) |
| `page` | `notice`; a prose question whose session neither the catalog nor the scanner names is a notice that needs the pane | `page:` | 14, and 10 for such a question |
| `pipeline` | `notice`, time-sensitive except `router-changed` | `pipe:` | 15 |
| `declared` | `poll` with letters: a declared prose question with options (C8.12). A declaration beside a native menu makes no item, and one with no options is its session's chat | `ask:` | 18 |

**CC-9.** `conductor` extends §4.2's list of sources, for the chats that the gateway's direct route carries (§7.4 step 6, C8.6): with stewards and conductors, with any other session John opens (§7.8), and a prose question's. A chat is one item per session, so a `chat:` item keeps the source it was made with: `discussion` when a discussion binding made it, else `conductor`; its `chat.route` says where John's next message goes (C1.2). A stored chat follows the catalog's row of its session, which the gateway reads at each tick of its engine and at each call that opens the chat or writes into it: its `positron` as the session's group and host say now (C1.6); for a chat made with the route `pane` while the catalog lacked its session, the direct route once the catalog lists it, in whatever state the chat is, with the asker of that row, `escapes.chat` enabled and no `marks.needs_pane`; and, for a conductor's or a steward's own session, the asker that names it, `asker.steward` and its topic among it, whoever made the chat, a call or a prose question. The check of text bound for a steward (C8.6) does not wait for that: it takes the chat as a steward's when the stored `asker.steward`, a stored `asker.conductor` of a steward's form, or the catalog's row names one. The app's chat follows these changes by its item events, never by the snapshot its screen opened with, and a Positron chat that the app holds withheld follows them too, for its route, its escapes and its marks, without a fetch. A prose question that the scanner pages for a session that the catalog or the scanner's record names becomes a message of that session's chat, `chat:<session>`: the agent's message, its text the page's detail as the pane showed it (`format` `pane`), its `ask` the question as §6.3 finds it, at the time the gateway first read the page; the chat is John's turn, back in the stream if it was done for now (§7.3). No `page:` item is made for it, and a `page:` item already stored for such a question closes `superseded` when its question joins the chat. A question whose session only the scanner's record names, the catalog lacking it, joins a chat with the route `pane`; but while the session's host has never been listed since the gateway started, as a remote is at the engine's first ticks, the question waits, shown nowhere, for that first listing, at most 35 s from the engine's first tick, and is folded at the tick that brings the listing, or with the route `pane` once the 35 s have passed. Withdrawal's rule 3 applies to such a chat by the location and the time kept with that message: a chat that holds a prose question's message leaves the stream as `resolved_elsewhere`, reason `answered_in_pane` (`Answered in the pane`), when a new pass reads its question's location cleanly and finds no question there and no send of the gateway's to the session is `sending` or `sent`. It comes back with the session's next agent message or its next prose question (§7.3). A question asked again in the same words is its next question too: it joins the chat as a message of its own, at the time of that asking, once the question has left the pane and come back, which the chat's own `Answered in the pane` shows for a pass begun after that close, and otherwise a pass, begun after the last asking, that read the question's location cleanly and found none. While the question has stayed on screen the chat holds it once, however many passes page it, so that a chat put down with Done for now does not come back at each pass. Like any chat, it leaves with Done for now, not Mark read (C3.3's `use_done`), and joins no batch.

### 1.4 States and the unread stream (§4.7; CC-10)

| `state` | `stream` | Arises |
|---|---|---|
| `open` | its run | registered; or back after an undo, or after Mark read's 4 hours |
| `held` | `null` (the undo strip shows) | an app write inside its hold |
| `sending` | `null` | the gateway has called the owner |
| `answered` | `null` | `recorded`, a steward's `applied`, a chat turn complete |
| `awaiting_confirmation` | `null` | the router's `awaiting_confirmation`; `uncertain` if unsettled after 2 minutes |
| `uncertain` | its run, `Check` | see §4.7 |
| `refused` | its run while the question is open, else `null` | the router refused |
| `not_applied` | its run, `Not applied` | a default won before John's answer |
| `resolved_elsewhere` | `null` | answered in the pane, superseded, gone, session ended; or no longer current (C1.8, "Currency") |
| `answered_on_discord` | `null` | the router's `reply` is a Discord id |
| `defaulted` | `null` | a DECISIONS.md line `by: steward default` |
| `policy` | `null`, never in the stream | the standing Yes, `reply` `policy:` |
| `marked_read` | `null` | Mark read or Not a question |
| `done_for_now` | `null` until the agent writes again | a chat closed by John; `chat.parked` while his turn is unfinished |
| `cleared` | `null` | a notice's condition cleared; or its session ended, or it expired (C1.8, "Currency") |

### 1.5 Reasons (§4.7; CC-10)

`reason` is `{code, text, at}`. The text is the gateway's, from this table; for a Positron item it never quotes the asker's words (C1.6), and the three codes whose text quotes the default take fixed texts in its place: `default_applied` reads `Default applied {HH:MM}Z`, `dropped` reads `Dropped {time}`, and `not_applied` reads `Default applied {HH:MM}Z; your {key} was not applied`. For such an item C11.1's line for a steward's default is `Default applied {HH:MM}Z.`, and C11.2's `not_applied` receipt reads as the reason does.

| `code` | `text` |
|---|---|
| `answered` | `Answered {key} · {secs} s`; from a notification: `Answered {key} from the {iPhone or Watch}` |
| `answered_text` | `Answered (text)` |
| `answered_chat` | `Continued in the chat`; for No, then chat: `Answered {key}, then chat` |
| `answered_on_discord` | `Answered on Discord` |
| `answered_in_pane` | `Answered in the pane`, or `Answered in the pane: {key}` |
| `superseded` | `Superseded` |
| `question_gone` | `Question gone` |
| `session_ended` | `Session ended` |
| `moved_on` | `Session moved on` |
| `nothing_asked` | `Nothing asked` |
| `resolved_in_session` | `Resolved in the session` |
| `default_applied` | `Default applied: {default}, {HH:MM}Z` |
| `dropped` | `Dropped: {default} applies` |
| `policy` | `Approved by your standing policy` |
| `marked_read` | `Marked read` |
| `noise` | `Noise` |
| `done_for_now` | `Done for now {time}` |
| `cleared` | `Progress resumed {time}`, `Running again {time}`, `STATUS fresh again {time}`, `Hold ended {time}` |
| `expired` | `Expired {time}` |
| `not_sent_restart` | `Not sent: gateway restarted` |
| `uncertain` | `Uncertain: check the session` |
| `refused` | `Changed or answered in the pane; nothing sent` |
| `not_applied` | `Default applied {HH:MM}Z: {default}; your {key} was not applied` |
| `awaiting_confirmation` | `Sent; the display has not caught up` |

### 1.6 The Positron rule (§13.13; CC-11)

For an item with `positron: true`, every **stored or pushed** form carries `withheld: true` and `null` in the *text set*. The forms are: event snapshots (sync and stream), `GET /v1/items?state=open`, `GET /v1/items?tag=` (C3.2; CC-84), `GET /v1/history` (search included), `message` events, the app's database and outbox, notifications, through Home Assistant and by web push, operational logs and the audit.

The text set:
- `asker.title`, `ask`, `context`, `options` (all of it, so `null`, not `[]`), `default` (all of it), `command`;
- `risk.rule` and `risk.context_word`, which name words of the ask, and `native.location`, which holds the session's title;
- `answer.text`, `answer.condition`, `chat.live_line`, and `chat.quick_replies` (as `[]`);
- a chat message's `text` and `ask` (C2.2), and pane text.

What remains is ids, hashes and the fields that are not words: the item's id, kind, source, host, group, tool, age, state, stream, `risk.level`, `deadline`, the marks, the fingerprint, the digest and the tag. `reason.text` for such an item never quotes the asker. Its notification says only `Positron item`, with Later and Open (C7.2); a replacement for it says only how it closed, in the reason's Positron form, and a summary that counts it names no host (C7.2, C7.8).

Only six calls return a Positron session's words beyond its title. Four return the text set, with `withheld: false`: `GET /v1/items/{id}`, `GET /v1/items?ids=`, `GET /v1/chats/{id}/messages` and `GET /v1/sessions/{id}/pane`. Two are the fleet's session reads (C3.7), which serve every session's said line and doing text, and the detail its whole last response, a Positron session's whole as any other's: `GET /v1/sessions?ids=` and `GET /v1/sessions/{session_id}`. The app holds what the six return in memory only, drops it when it leaves the foreground (on a Mac, where the app stays in the foreground while another app is in front: when it goes to the background, when the screen locks, and after 10 minutes with no click or key press in it), and computes a Positron item's digest from that fetched copy, so it answers one only after fetching it. Offline, the row reads `POLL · Positron item · hera · 12m`, takes no swipe, and takes no answer. Wherever the system can show a screen's title (the item screen, the chat, a chat's own window, and so the iPad's App Exposé, window switcher and Window menu), a Positron item or chat is titled `Positron item`, its asker shown only in the content.

An event takes its form from its item as the store holds it when the event is served, not when it was written. An item that turns Positron keeps its earlier events in the log, and they are served withheld from then on, in sync and the stream alike; so is the event of an item the store no longer holds, since the gateway cannot then tell.

A chat that turns Positron takes what the app kept of it out of every stored form. The app's write of the chat's first Positron snapshot removes the chat's queued messages from the outbox, in the same transaction, and withholds the messages it had stored of the chat, those stored before any snapshot of the chat included. Each removed text goes back to the chat's composer, in memory only, with C11.7's `Not sent · Send` there and, unless a newer write's Undo strip is showing, on the strip for 2 s. The app never sends, nor moves into a stored draft, an outbox message whose chat it holds as Positron, and nothing is sent again by itself. A message already on its way, its POST out, when the chat turns is settled by hera's answer: one that hera took is not handed back, and one refused or unanswered has its text come back once, with `Not sent · Send`. The outbox refuses to queue a message for a chat that the store holds as Positron.

The fleet (`GET /v1/fleet`, CC-22, its `fleet` frames, and the steward detail `GET /v1/stewards/{name}`, C3.7) is none of these forms: it serves every session's and every conductor's `title` whole, a Positron session's and a Positron conductor's included, each session with its `positron` mark, and it serves no said line, doing text or last response of any session, since the app keeps the fleet in memory only and never stores it. A Positron conductor's `purpose`, and its steward detail's `members`, `decisions` and `digest`, are its words too; they are served whole, as its title is, and held under the same memory-only rule. A `fleet` frame carries only a revision and a time. The app keeps the fleet, its frames, the on-screen read's said lines and doing texts, and the session and steward details in memory only, never in its store, its outbox or a log, and drops all of them, whatever their sessions' groups, whenever it purges a Positron item's text: when it leaves the foreground, at a revocation, and on a Mac when it goes to the background, when the screen locks, and after 10 minutes with no click or key press in it. A fleet, on-screen or detail read begun before a purge keeps nothing when it returns after it (the purge's epoch, as for Positron items). At a purge a detail keeps the ids of the open items it drew, ids of stored items alone, until the fleet is read again; a sheet open on a personal item stays open with its text, and a Positron item's closes. "A log" is the app's operational and timing logs and its crash reports: none holds a title, said line, doing line, last response, member, decision or digest text. A test reads the store and the outbox after a fleet load and after a purge and finds none of those texts, nor a title that only the fleet served, and finds the fleet model empty after a purge followed by a late reply. A session detail's navigation title for a Positron session is `Positron item`, as an item's is, its title shown only in the content.

### 1.7 Examples

An open Claude poll, as `GET /v1/items/qna:2b3b5c56de32` returns it while the approved copy carries R6 and the snapshot marks the menu's "Type something." and "Chat about this" rows. Its `display_digest` is vector D1 of C12.

```json
{
  "id": "qna:2b3b5c56de32", "seq": 1042, "rev": 1,
  "kind": "poll", "source": "menu", "shape": "derived",
  "positron": false, "withheld": false,
  "asker": {"session_id": "0a1b2c3d-1794000000", "title": "ares-pipeline", "tool": "claude", "host": "hera",
            "group": "my-sessions", "conductor": null, "steward": null, "topic": null},
  "since": "2026-11-07T22:08:10.000Z",
  "ask": "Write the migration for file (2) only, or both?",
  "context": "⏺ I compared the two migration files. File (1) only renames columns; file (2) also\n  rewrites the archive index.",
  "context_format": "pane",
  "options": [
    {"key": "1", "label": "File (2) only", "description": "Rewrites the index; leaves (1) for later",
     "recommended": true, "enabled": true, "disabled_reason": null},
    {"key": "2", "label": "Both files — one migration", "description": "One migration, a longer lock",
     "recommended": false, "enabled": true, "disabled_reason": null},
    {"key": "3", "label": "Neither: leave café as is", "description": "Stop and report back",
     "recommended": false, "enabled": true, "disabled_reason": null}
  ],
  "escapes": {"reply": {"enabled": true, "via": "router-text", "reason": null},
              "chat": {"enabled": true, "via": "router-chat", "reason": null},
              "more": null, "drop": null},
  "blocking": {"value": true, "how": "modal", "blocks": null},
  "time_sensitive": {"value": false, "how": null},
  "deadline": null, "default": null,
  "risk": {"level": "routine", "rule": null, "context_word": null},
  "command": null,
  "fingerprint": "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5",
  "display_digest": "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
  "native": {"router_id": "2b3b5c56de32", "router_status": "pending", "question_index": 0,
             "tool_use_id": "toolu_01HxQ3sV9cK2mN8bR4tY7wZp", "steward": null, "q_id": null,
             "discussion_ids": [], "request_id": null, "dedupe_key": null, "location": "local/ares-pipeline", "kind": null},
  "form": null, "chat": null,
  "state": "open", "stream": "blocking", "reason": null, "answer": null,
  "marks": {"needs_pane": null, "still_open": false, "reread_at": null, "rereading": false, "returned": false},
  "notice_action": null, "tag": "2805c8d5d9dfcc11", "notified": null
}
```

A Positron poll's snapshot, as it travels in an event, from a copy that lacks R6:

```json
{
  "id": "qna:7d0e4b1c9a2f", "seq": 1043, "rev": 1,
  "kind": "poll", "source": "menu", "shape": "derived",
  "positron": true, "withheld": true,
  "asker": {"session_id": "9b8a7c6d-1794005000", "title": null, "tool": "claude", "host": "hera",
            "group": "Positron", "conductor": null, "steward": null, "topic": null},
  "since": "2026-11-07T22:10:02.000Z",
  "ask": null, "context": null, "context_format": "pane", "options": null,
  "escapes": {"reply": {"enabled": false, "via": null, "reason": "Needs the pane for now"},
              "chat": {"enabled": false, "via": null, "reason": "Needs the pane for now"},
              "more": null, "drop": null},
  "blocking": {"value": true, "how": "modal", "blocks": null},
  "time_sensitive": {"value": false, "how": null},
  "deadline": null, "default": null,
  "risk": {"level": "protected", "rule": null, "context_word": null},
  "command": null,
  "fingerprint": "5f0c9d2e7b4a1c3d8e6f0a2b4c6d8e0f1a3b5c7d9e1f3a5b7c9d1e3f5a7b9c1d",
  "display_digest": "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00",
  "native": {"router_id": "7d0e4b1c9a2f", "router_status": "pending", "question_index": 0,
             "tool_use_id": "toolu_01PqR7sT2uV4wX6yZ8aB0cDe", "steward": null, "q_id": null,
             "discussion_ids": [], "request_id": null, "dedupe_key": null, "location": null, "kind": null},
  "form": null, "chat": null,
  "state": "open", "stream": "blocking", "reason": null, "answer": null,
  "marks": {"needs_pane": null, "still_open": false, "reread_at": null, "rereading": false, "returned": false},
  "notice_action": null, "tag": "6a1d9e3f0b7c2e45", "notified": null
}
```

A steward question whose steward has not yet read S2 and S3 (§6.4); its digest is vector D2. Only the fields that differ in shape are shown here; a real snapshot carries every field.

```json
{
  "id": "stq:nix-steward:nix-4", "kind": "poll", "source": "steward",
  "asker": {"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "tool": "claude", "host": "hera",
            "group": "conductor", "conductor": "nix-steward", "steward": "nix-steward", "topic": "nix-config"},
  "ask": "pin nixpkgs to 24.11",
  "options": [
    {"key": "A", "label": "pin", "description": null, "recommended": false, "enabled": false,
     "disabled_reason": "Answer in the pane or on Discord: the steward has not read the app's label yet"},
    {"key": "B", "label": "follow unstable", "description": null, "recommended": false, "enabled": false,
     "disabled_reason": "Answer in the pane or on Discord: the steward has not read the app's label yet"}
  ],
  "escapes": {"reply": {"enabled": false, "via": "steward-condition", "reason": "Answer in the pane or on Discord: the steward has not read the app's label yet"},
              "chat": {"enabled": true, "via": "conductor", "reason": null},
              "more": {"enabled": true, "via": "conductor", "reason": null},
              "drop": {"enabled": false, "via": "conductor", "reason": "Answer in the pane or on Discord: the steward has not read the app's label yet"}},
  "blocking": {"value": true, "how": "steward-items", "blocks": 2},
  "deadline": "2026-11-08T17:00:00.000Z", "default": {"text": "hold", "by_text": "17:00Z"},
  "risk": {"level": "routine", "rule": null, "context_word": null},
  "display_digest": "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53",
  "native": {"router_id": null, "router_status": null, "question_index": null, "tool_use_id": null,
             "steward": "nix-steward", "q_id": "nix-4", "discussion_ids": [], "request_id": null,
             "dedupe_key": "4f1c0e9b8a7d6c5b4a3928170f6e5d4c3b2a19087f6e5d4c3b2a190807f6e5d4", "location": "local/conductor-nix-steward",
             "kind": null}
}
```

A Bash permission dialog that offers a persistent permission (§4.3 row 7), from a copy that carries R8: its snapshot's `one_time` is `{"yes": "1", "no": "3"}` (C8.1), so the item serves the one-time Yes and the No under their native labels and numbers, and never the always-allow row 2. Only the fields that differ in shape are shown.

```json
{
  "id": "qna:4e7a1c9b0d2f", "kind": "yesno", "source": "permission",
  "ask": "Do you want to proceed?",
  "options": [
    {"key": "1", "label": "Yes", "description": null, "recommended": false, "enabled": true, "disabled_reason": null},
    {"key": "3", "label": "No, and tell Claude what to do differently (esc)", "description": null,
     "recommended": false, "enabled": true, "disabled_reason": null}
  ],
  "escapes": {"reply": null, "chat": {"enabled": true, "via": "no-then-chat", "reason": null},
              "more": null, "drop": null},
  "blocking": {"value": true, "how": "modal", "blocks": null},
  "risk": {"level": "risky", "rule": "permission-dialog", "context_word": null},
  "command": {"text": "pytest -q gateway/tests", "warning": null, "clipped": false},
  "marks": {"needs_pane": null, "still_open": false, "reread_at": null, "rereading": false, "returned": false}
}
```

A prose question's chat on the direct route (§4.3 row 10, CC-9): the session's chat, John's turn, its newest agent message the question. Only the fields that differ in shape are shown.

```json
{
  "id": "chat:0a1b2c3d-1794000000", "kind": "chat", "source": "conductor",
  "ask": "Which constraints matter to you for the archive format: size, append speed, or ease of reading by hand?",
  "options": [],
  "escapes": {"reply": null, "chat": {"enabled": true, "via": "conductor", "reason": null},
              "more": null, "drop": null},
  "blocking": {"value": false, "how": null, "blocks": null},
  "fingerprint": null,
  "chat": {"session_id": "0a1b2c3d-1794000000", "route": "conductor", "binding": null, "turn": "john",
           "parked": false, "live_line": null, "quick_replies": [], "last_agent_at": "2026-11-07T22:02:10.000Z"},
  "marks": {"needs_pane": null, "still_open": false, "reread_at": null, "rereading": false, "returned": false}
}
```

### 1.8 Withdrawal: the rules and their order (§4.8; CC-67)

An item leaves on positive evidence only, never because a read failed, and always with one of C1.5's reasons (§4.8). The gateway's tick applies the eight rules of withdrawal and then the rules of currency (below, "Currency"), in this order, to what the tick's one read of its sources shows. A store that could not be read, a host whose listing was not got, a pass that is not new or that read a location with errors, and a steward whose files were not read each say nothing, and a rule that would read them does nothing.

| Rule | Evidence | What becomes of the item |
|---|---|---|
| 1 | a card's router row has left `pending` (C8.1, C8.2) | by the row's status and its `reply`: `answered`, `answered_on_discord`, `policy`, or `resolved_elsewhere` |
| 2 | a card asked again at its location, with the same ask and options, within 10 minutes of the one before it leaving | the new card keeps the place of the one it superseded (UX-15) |
| 3 | a new pass read the item's location cleanly and found no question there | `resolved_elsewhere`: `question_gone` for a card and for a question's page, `answered_in_pane` for a chat that holds a prose question's message (CC-9) |
| 4 | a DECISIONS.md line names a steward's q-id, its ledger row is gone, or its topic is closed (C8.5) | as the line says: answered, defaulted, dropped, or closed with no decision |
| 5 | a chat's session shows a human request that the gateway did not send, or an agent's new message; a declared question's session has moved on, ended or asked again (C8.12) | `resolved_elsewhere`, or back in the stream (§7.3) |
| 6 | a notice's condition cleared: a stall, an error, a stale steward STATUS, a hold (C8.10); a missed menu left | `cleared`, with C1.5's text for its kind; a missed menu, `resolved_elsewhere` |
| 7 | the transcript's reader no longer shows the item's `tool_use_id` pending (below) | `resolved_elsewhere`, `answered_in_pane` |
| 8 | Mark read's 4 hours have passed on an item still open at its source | back in the stream, once (§4.7) |
| 9 | the item's session is gone: absent from two clean listings of its host, or listed archived, stopped or queued, for two minutes (below) | `resolved_elsewhere`, `session_ended`; a notice, `cleared`, `session_ended` |

**Rule 7, the transcript watch** (§4.8's seventh row; CC-67). It applies to a `qna:` item whose `native.tool_use_id` is not `null`, a Claude menu, a form or its review whose join named the call (§4.9), while the item is `open`, `held`, or `refused` in its run, and its current step's router row reads `pending` or `publishing`. An item `sending` or `awaiting_confirmation` is its executor's and rule 1's. A Pi or Codex card has no `tool_use_id` and leaves by rules 1 to 3 alone.

- **The read** is the launcher's `transcript` with the request `{"op": "question"}` and the row's `identity` (C8.7), the read that joined the card. It is made for an item at the first listing of its session's host that shows the session's substate other than `interactive-menu`, after a listing that showed it there or after the item's registration: the catalog is the trigger, hera's listing every 10 s and a remote's every 60 s. Otherwise it is made once in 60 s, counted from the item's last such read, its join's included. At most four such reads start in one tick, the item longest unread first. A session whose host's last listing failed is not read. A tick that cannot judge an item, the router's store unread or its host's listing not got, moves neither that count nor the trigger: the item's last read and a trigger already spent stand until a tick that reads both, so that neither a store nor a listing that fails once brings a read of its own.
- **What proves it.** A read whose `outcome` is `pending` or `completed`, and whose `pending_questions` is a list of calls in the reader's form, none of which carries the item's `tool_use_id`. The reader has then resolved the conversation that the row's identity names, read its transcript to its end, and found the call answered, or no longer among the calls of the session's latest request. After such a read the gateway reads the item's router row again and withdraws the item only while that row still reads `pending` or `publishing`. A row that has left them is rule 1's at the next tick, with the winner that its `reply` names, so that an answer from Discord or from a device is never credited to the pane.
- **What proves nothing.** A read whose `outcome` is `held`, whatever its reason: a conversation that changed or restarted, a session that stopped, a transcript that moved while it was read or that the reader could not follow. A launcher that failed, timed out or printed anything but a JSON object. A read not made, while no copy is approved. And a `pending_questions` out of the reader's form. Each leaves the item as it is, and the read is made again 60 s on.
- **How the item leaves.** `resolved_elsewhere`, with the reason `answered_in_pane` in its first text, `Answered in the pane`, its `at` the time of the read. No option is named: the reader gives the calls still pending and nothing of an answered call's result, so the gateway cannot tell an option chosen from text typed in the menu's own row or from the menu dismissed. Naming the option, C1.5's second text, waits for a change to the reader, which is the director's.
- **Its winner** (C3.1) is `{"by": "pane", "device_id": null, "via": null, "choice": null, "at": <the read's time>}`. A later answer to the item is 409 `already_answered`, `Already answered in the pane.` (C11.0). A hold on it is dropped, its receipt `dropped` with the code `resolved` and the line `Not sent: already answered in the pane` (C11.2). A notification that stands for it is replaced by `Answered in the pane · {time}` and cleared (C7.9, C11.5).
- **The row after it.** The router's row stays `pending` until the scanner's own pass settles it. Registration never reopens an item that rule 7 closed, and when its row later leaves `pending`, the item keeps its reason, its time and its winner.

**Currency: the Inbox page holds only what is current** (John's decision of 2026-11-29, J82). An item stays in the stream only while its session still exists on its host and is not stopped, while the turn that asked is still its session's newest, while it asks John something, and, for a notice, while what it reports is still true and for no longer than a day. An item that fails one of these leaves the stream by itself and is listed in the history with its reason; nothing is deleted, and no state is new. The rules below are applied after rule 8, to the items that are `open` in the stream and to no other.

- **Nothing leaves on doubt.** An item that is `held`, `sending`, `awaiting_confirmation`, `uncertain` or `not_applied` is never closed by these rules. Nor is an item with a write of John's in flight: a hold that stands on it, a message's and a Done for now's among them; a send of the direct route's to its session that is being typed; or a message of his in its chat that has not yet been typed into the session, in its hold, `sending`, `saved`, `waiting` or `not_picked_up` (C2.2). A message that was sent and waits for its reply is not in flight. A host whose last listing was not got, a host that no listing names, a read that failed, and a single listing that lacks a session each close nothing.
- **Rule 9, the session is gone.** The item's session is absent from its host's listing, or the listing shows it archived, `stopped` or `queued`: by a listing of that host that was got, in two clean listings or more in a row, and for 120 s from the first of them, so that a row that did not parse, a session newer than one listing, and a restart close nothing. A listing that was not got neither counts nor breaks the run; one that shows the session there, in any other status, `error` among them, starts it over. The item leaves `resolved_elsewhere`, `session_ended`; a notice leaves `cleared` with the same code. It applies to every item that names a session, the chat of a session whose discussions all went inactive among them, which nothing else reads again. **It returns**: an item that left so comes back to the stream when a listing that was got names its session again, neither archived nor halted, and its source still holds its question open, a card's router row `pending` or `publishing`, a steward's files, the pass's pages, a session's menu, a declaration that stands; a chat does not, and comes back as any chat does (§7.3).

## 2. Events and sync (§12.6)

### 2.1 The event (CC-13)

```json
{"seq": 1042, "at": "2026-11-07T22:08:14.512Z", "type": "item", "data": {}}
```

| `type` | `data` | Note |
|---|---|---|
| `item` | an Item snapshot: `context` `null`, and the text set withheld for Positron items | every change to an item, read changes included |
| `message` | a ChatMessage (C2.2) | each chat message, and each change to one |
| `hold` | a Hold (C2.3) | a hold placed, applied, cancelled or dropped |
| `roster` | a Device (C6.5) | pairing, approval, revocation, and a rekey begun, confirmed or dropped, which turn its `rekey_pending` |

- `seq` is an integer from 1 that only increases. Compaction (C2.5) leaves gaps.
- Dashboard data, health and counts are never in the log. Health and counts travel as stream frames (C2.4) and in the sync response; the dashboard's revision travels as a `fleet` frame, and its snapshot only by `GET /v1/fleet` (C3.7).

### 2.2 Chat messages (§7)

| Field | Type | Null | Rule |
|---|---|---|---|
| `chat_id` | string | no | `chat:<session>` |
| `message_id` | string | no | the device's UUID for John's; for the gateway's, `m-` and the seq of the message's first event, which never changes |
| `seq`, `rev` | int | no | as for items |
| `from` | string | no | `agent`, `john`, `other`: a divider, and from slice 2 the muted line of other input (§7.5) |
| `via` | string | yes | John's: `app`, `ha`, `discord`, `pane`; other, from slice 2: `pane` ("You, in the pane: …"), `session` ("Another session sent a message"); `null` on a divider |
| `device_id` | string | yes | John's from the app |
| `at` | timestamp | no | |
| `text` | string | yes | `null` when withheld |
| `format` | string | no | `markdown`, `plain`, `pane` |
| `ask` | string | yes | the question the agent's message ends with, shown bold; `null` when withheld |
| `binding` | string | yes | its discussion id; `null` on the direct route |
| `divider` | string | yes | `restarted` ("Session restarted 14:40: new conversation"), `fresh-context` ("Fresh context 14:40"), `binding-lost` (D2); the message then has no text |
| `after_other_input` | bool | no | an agent's reply that follows other input in the session (C11.4's mark). The direct route sets it when the session took a human request the gateway did not send between the gateway's previous send to it and this reply's prompt; a compaction summary there reads as such a request, since the transcript does not tell the two apart |
| `delivery` | Delivery | yes | John's messages only |
| `withheld` | bool | no | |

**Delivery** (§7.6): `state`, `wait`, `line`, `hold_id`, `due_at`, `saved_at`, `sent_at`, `replied_at`, `resend` (bool: Send again offered). `line` is the text shown under the message, from C11.4. `resend` is `true` only for a message held before anything was typed, `held_unsent`, and Send again goes by the route that held it (C3.4): a discussion's turn, whose `binding` names its discussion, is sent again as a new turn of that same discussion, save where the chat ends, at the tap of Send again, with a message that the director does not hold (C3.4, CC-75), and a message of the direct route's, whose `binding` is `null`, by the direct route. A message held after its send, `held_uncertain` or `held_no_reply`, is never offered again.

| `state` | From R2's turn row (C8.4) |
|---|---|
| `in_hold` | the gateway's hold, before the submit |
| `saved` | `received`, no wait recorded or under 60 s old |
| `waiting` | `received` with `wait` set, 60 s or older |
| `not_picked_up` | `received`, older than 2 minutes, `wait_at` null or 2 minutes old |
| `sending` | `submitting` |
| `sent` | `waiting` |
| `replied` | `ready`, `done` or `notice` (C8.3) |
| `held_unsent` | `held` with `hold` `not-sent`; `resend` true |
| `held_uncertain` | `held` with `hold` `uncertain` |
| `held_no_reply` | `held` with `hold` `no-reply` |
| `session_stopped` | the catalog shows the session stopped; the line says whether it was sent |
| `refused` | the gateway refused it after acceptance |
| `cancelled` | undone; the app puts the text back in the composer |

**A discussion chat's agent messages** are read from the director's store, each from one row of it and stored once under that row's name (C8.3): a discussion's opening question, the session's reply to a turn, and, while the approved copy carries the handover (C8.9), a later message under the same request and the session's current message shown after a hold. The app names the newest agent message that a chat listed when John sent (`shown_message_id`, C3.4), and for a discussion's turn the gateway hands the director its own name for that message (C8.4), so that the reply is typed only under the question he had read.

The direct route (§7.4 step 6; C8.6), which carries every chat the director has not bound, and in a chat that it has bound John's reply under a message that the director does not hold (C3.4, CC-75), and which these tables and the wire name `conductor` after the conductors it first served, has no turn row: its messages go `in_hold`, `sending`, `sent` ("Sent; no reply matched yet", or "Queued; the session is working" for a Claude session that took it while working, C8.6) and `replied`. A send whose text may have landed is `held_uncertain`. One that agent-deck refused before its first batch of keys (C8.6's refusals before typing: no input prompt, a menu, a dialog or a draft, the session's send lock held), or that a change of the session at the gateway's recheck kept from going, or, in a session that a discussion binds, that a turn of its discussions still unsettled kept from going (C8.6, "One writer at a time"), is `held_unsent`, with Send again; one that the recheck found stopped is `session_stopped` (`Session stopped {time}; your message was not sent`); and one refused before anything was typed for any other reason, a session that agent-deck cannot find or an agent-deck that could not be started, is `refused`. The reply is the first completed turn of the session that answers John's exact text after a transcript baseline taken just before the send, read with the approved copy's `thread_transcript` (`snapshot`, then `poll`) through the launcher's `transcript` (C8.7). A sent message whose reply cannot be matched, because the session took another human request before or after its prompt, or because no reply came within the hour, is `held_no_reply`. So, at once, is a No, then chat's text that the router typed into the dialog while the gateway holds no baseline for that write (C3.3): no reply can be matched to it. One held for want of a reply in its hour is read again from its baseline every five minutes for up to a day after its send, so that a reply that comes later still joins the chat and the message turns `replied`.

### 2.3 Holds (§6.6)

A Hold: `hold_id`, `device_id`, `op`, `target` (an item or chat id), `targets` (the ids of a batch, else `null`), `state` (`held`, `applied`, `cancelled`, `dropped`), `due_at`, `reason` (a Reason when dropped, with C11.2's code and line for the drop: `Not sent: already answered in the pane (B)`, `Not sent: gateway restarted`, `Not sent`).

A hold leaves `applied` only to be dropped, and only when its op's applier wrote nothing: `not_sent` when the applier says it sent nothing, or fails before its first write, as an item still `held` by the hold shows; and `restart`, with `Not sent: gateway restarted`, when a start finds the applier cut off before its first write: an item still `held` by the hold, a message still `in_hold`, or a steward call that no send names. A write whose outcome is unknown stays `applied`: a chat message whose submit told nothing while the discussion store could not be read stays `sending`, since R2 may have saved its turn, and its hold is never dropped (C8.4). When a message's or a Send again's hold is dropped after `applied`, the app's strip shows the drop's reason for 2 s, unless a newer write's Undo strip is showing, and nothing goes back to the composer: the message stays in its chat as its delivery says, with Send again where hera offers it (C2.2).

`op` is one of `answer`, `reply`, `chat` (a held Chat on an item, C3.3), `more`, `drop`, `read`, `unread`, `read-batch`, `message`, `resend`, `done`, `digest`, `undo-decision`.

### 2.4 Sync and the stream (CC-14, CC-15)

**`GET /v1/sync?after=<seq>&limit=<n>&audit_after=<n>&build=<commit or dev>&profile_expires=<timestamp>`**

- `after`: the device's cursor, 0 at first. `limit`: 1 to 500, default 500. `audit_after`: the last audit seq the device verified, 0 at first.
- `build`: the commit embedded in the app (C9.4), or `dev`. `profile_expires`: the embedded profile's expiry, left out in the Simulator.
- A web device (C6.2) reports its bundle's id as `build`, 64 lowercase hex (C9.4; CC-80), and sends no `profile_expires`. From a web device any other `build`, a commit or `dev` among them, a missing `build` and a `profile_expires` are each 400 `malformed`; from any other device a `build` of 64 hex is 400 `malformed`.
- The device repeats the call until `next` equals `head`: on every open, on every return to the foreground, on reconnection and on pull to refresh. An Open link syncs first, then finds its item by `tag`.

```json
{
  "events": [],
  "next": 1042, "head": 1042, "more": false,
  "audit": {"records": [{"seq": 905, "body_sha256": "b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6",
                         "hash": "23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b",
                         "op": "answer", "device_id": "7c1e2b9a40d3",
                         "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null,
                         "write_id": null}],
            "head": 905, "more": false,
            "base": {"seq": 0, "hash": "0000000000000000000000000000000000000000000000000000000000000000"}},
  "roster": [],
  "counts": {"unread": 44, "blocking": 12, "rest": 32, "questions": 9, "chats": 21, "notices": 14, "badge": 9,
             "check": 1, "unreachable": {"clio": 11}},
  "health": {},
  "server_time": "2026-11-07T22:20:05.311Z"
}
```

- `next` is the seq of the last event returned, or `after` when none is. `head` is the highest seq at the time of the read.
- `audit.records` holds at most 1,000 summaries after `audit_after`. The device checks each link by C4.5's formula from its stored hash, and checks each `answer_id`, `message_id` and `write_id` attributed to it against its own journal (§12.9). A break or a stranger raises the device's own alarm.
- **A summary's ids** (CC-96; John's decision of 2026-11-23, J54). `device_id` is the device that the record names, and the three beside it are the ids of a device's own making that the record's body names, each `null` where the body names none: `answer_id`, an answer's; `message_id`, a message's, a reply's, a held chat's and a Send again's; and `write_id`, that of a signed write which is neither (C3.1), so that §12.9's check covers every write a device signs and not its answers and messages alone. A record of such a write in a device's name whose `write_id` that device's journal lacks is a stranger as an answer's is, and raises the same alarm, `stranger:<id>`, `<id>` the write's, under C11.7's same line, `An action was recorded in your {name}'s name that it did not take.`, which says `An action` of an answer, of a message and of such a write alike (John's decision of 2026-11-25, J67). **An id is held to what it was signed as.** The journal keeps with each id what the device signed it as, and a record's `write_id` is held to an id signed as a write's alone, its `answer_id` and its `message_id` to an id signed as an answer's or a message's alone, which two share one id space, a reply's and a held chat's hold naming its `message_id` as its `answer_id`: a record that names as its `write_id` an id the device signed as an answer's or a message's, or as its `answer_id` or `message_id` one it signed as a write's, is a stranger by that id. With the gateway's refusal of a `write_id` that a record already names (C3.1), no id that a sync has served a device lets a signed write which is no answer and no message be made in its name unseen. **An id is bound by the first record that names it** (the fix wave of the web client's parity pass, 2026-11-27): an `answer_id` and a `message_id` are served by a sync too, a refused answer's among them, and the journal holds each as its own, so the gateway takes a request under one of them only as the answer or the message that the first record of the id names, its binding tuple's hash kept in that record (C3.1, "The first record binds"). **An attempt under a spent id, or under an id bound to something else, is refused, recorded, and raises no alarm**: its record names the id in the device's name, as every refusal's does, and the journal holds that id as the device's own. Nothing was held and nothing sent, and the refusals stand in the audit on hera for whoever reads it there; the device's check says only that no write was made in its name under an id it did not sign. A record that names a device and none of the three, as a pairing's and what the gateway records by itself of a hold's end, is held to nothing. **Presence is a stated limit**, one of two, the other being a refused request sent once more under its id (C3.1, "The first record binds", its last sentences). `POST /v1/presence` is signed, is no write of record, and names no id: it is kept in memory and no record is made of it (CC-16). Its effect is that a blocking item's notification is held back while a device counts as present (C7.8), so a copied key that reports presence each minute holds back a blocking item's card with no alarm; the item still stands in the stream and in the app, and nothing is answered by it.
- `audit.base` is `{"seq": <n>, "hash": "<64 hex>"}`, the last pruned record: `0` and 64 zeros before any prune. A device verifies from its stored checkpoint whenever the checkpoint's seq is `base.seq` or more (the base never skips a record the device could check); a device whose checkpoint is `0` verifies from `base`; a device whose checkpoint is above `0` and below `base.seq` raises the alarm `chain:<seq>` with C11.7's device line `The audit was pruned past this device's checkpoint at record {seq}.` and then verifies from `base` (amended 2026-11-08 after the app's Task 10 review). A device whose checkpoint is above the page's `audit.head` raises the alarm `chain:<seq>`, `<seq>` its checkpoint's, with C11.7's device line `The audit ends before this device's checkpoint at record {seq}.`, and moves neither its checkpoint nor the time of its last verified sync. The checkpoint goes back to `0` only when John acknowledges that alarm, which stays stored as the record, at a pairing with another gateway (C6.1), and with the store at a revocation (§13.7); the next sync then verifies from `base`. A web device gives this alarm the id `rewind:<seq>` (added 2026-11-22). A web device's alarm has no Acknowledge and stands until the browser is paired anew: the checkpoint is not moved by it, nor by any check while it stands, and goes back only with the stores, at a pairing's commit and at a revocation; nothing is verified while it stands, whatever page hera serves (J51, 2026-11-23).
- **A break, and what its acknowledgement does on a web device** (John's decision of 2026-11-23, J50). A web device that finds a record which does not follow the last one it verified, or does not link to it (C4.5), raises the alarm `chain:<seq>`, `<seq>` that record's, with C11.7's device line `The audit chain broke at record {seq}.`, and keeps its checkpoint: until John acknowledges the alarm each sync is asked from the same checkpoint and nothing past the break is verified. When John acknowledges that alarm the record, its seq and its hash as served, becomes the device's checkpoint, so that the next sync verifies from it and holds to the journal what follows it (§12.9), and a later record that does not link raises an alarm of its own; the records between the old checkpoint and the adopted record are trusted on his word. The checkpoint is moved forward only, never back, and not at all while the alarm `rewind:<seq>` stands. **Which breaks are adopted**: one at a record hera served whose hash is in C4.5's one spelling. A break with nothing to adopt (a page that stops short of the audit's head with no more to come, `<seq>` then that of the record after the last one verified, or a record whose hash is in another spelling) raises the same `chain:<seq>` with the same line; its acknowledgement is noted and moves nothing, and while the fault is still found the device raises the alarm again at its next sync, so that the checks never stop without an alarm standing (John's decision of the same day, J57). The acknowledgement of a prune's alarm moves nothing, its check having gone on from `base` already. And the alarms acknowledged in the last 30 days, for which their records are kept, are listed in Health under those that stand.
- `roster` lists every device, so the device can alarm on one it did not see approved (§13.3). `health` is C10.1.

**`GET /v1/stream?after=<seq>`** returns `text/event-stream` while the app is in front:

```
id: 1043
event: item
data: {"seq":1043,"at":"2026-11-07T22:10:02.000Z","type":"item","data":{"id":"qna:7d0e4b1c9a2f"}}

event: counts
data: {"unread":45,"blocking":13,"rest":32,"questions":10,"chats":21,"notices":14,"badge":10,"check":1,"unreachable":{"clio":11}}

event: fleet
data: {"fleet_rev":13,"at":"2026-11-07T22:10:10.000Z"}

: keepalive 2026-11-07T22:10:17.000Z

```

- The `item` frame's `data` is abbreviated above; a real one carries the whole event.
- It first replays the events after `after`, then goes live.
- Log events carry `id:` (their seq) and `event:` (their type), and `data:` holds the whole event as compact JSON on one line, with C0.2's escapes for the characters a reader could take as line ends.
- `health`, `counts` and `fleet` frames carry no `id:`.
- **The `fleet` frame** (CC-52) carries `{"fleet_rev", "at"}` and nothing else: the fleet's revision (C3.7) and the gateway's clock. The gateway sends one to every open stream when `fleet_rev` moves, at most one every 10 s to a stream, the newest revision when it moved more than once in that time; a stream that opens gets none until the next move. While the app shows a fleet view (the Fleet, a session's or a steward's detail, a topic), it reads `GET /v1/fleet` again on a frame whose `fleet_rev` differs from the snapshot's it holds, a lower one included, since a restart begins the count again; it also reads it when such a view opens, on a return to the foreground and on reconnection. While a fleet view is shown it also reads `GET /v1/fleet` every 30 s, counted from its last read of it, whatever the frames, so that ages and greying stay true on a quiet fleet (C3.7). Otherwise it keeps nothing of the frame. The app never writes a frame to its store.
- A comment line every 15 s.
- In `loopback` mode (C0.7) its response is `Cache-Control: no-store` with `X-Accel-Buffering: no`, so that no proxy holds a frame back.
- The cursor travels in the query, so it is signed; `Last-Event-ID` is ignored.
- A dropped stream reconnects after 1, 2, 4, 8, 16, then every 30 s, and syncs before it reopens. The delay resets after a stream that lived 60 s.
- The gateway closes a revoked device's streams at once.

**CC-16. Presence.** SSE carries nothing from the app, so the app reports presence by `POST /v1/presence`: `{"foreground": true, "touched_at": "<timestamp>"}` on a touch, at most once every 10 s, and `{"foreground": false, "touched_at": null}` when it leaves the foreground. A device counts as present while it is in front and its last touch is under 60 s old; an iPad left open without a touch does not count (§9.2). A key press in the app is a touch on any device with a hardware keyboard, an iPad's or an iPhone's as a Mac's. Text John types into one of the app's fields is a touch on any device, whatever keyboard it comes from, the one on the screen included; text the app itself puts into a field, as a message put back in the composer, is none. A field's write is a touch only when it changes the field's text, and the Reply sheet's field is one of these fields, as a chat's composer is. On a Mac a click in the app's windows is a touch too, and the app is in front until it goes to the background or the screen locks, when it reports `foreground: false`: so a Mac in use counts as present.

### 2.5 Too old, and authority (§12.6)

- Events older than 30 days are compacted, except the latest event of every item not yet closed.
- A cursor older than the oldest event kept gets **410** `resync`, with `args.oldest` and `args.head`, from `/v1/sync` and from `/v1/stream` before the stream starts.
- The device then reads `GET /v1/items?state=open` and `GET /v1/history?since=<30 days ago>`, replaces its cache, and resumes `/v1/sync` from the `head` the open-items response carries. That `head` is read in the same transaction as the items, so nothing falls between.
- The gateway's store decides every state. The device marks only "sending", and the next event replaces the mark.

### 2.6 Counts (§5.3, §9.8; CC-43)

| Field | Counts |
|---|---|
| `unread` | every row in the unread stream, both runs, items on unreachable hosts included: the title's number |
| `blocking`, `rest` | each run's rows |
| `questions`, `chats`, `notices` | the same rows by kind, the Inbox page's three groups (John's decision of 2026-11-29, J82): the rows of kind `poll` or `yesno`; those of kind `chat`; and those of every other kind, a kind that a client does not know among them. The three add up to `unread`. The order of the rows inside a group is the client's alone, and no field of an item carries it |
| `badge` | open blocking items and open time-sensitive items in the unread stream, on reachable hosts only |
| `check` | items in state `uncertain`: "1 to check" |
| `unreachable` | `{host: rows}` for each unreachable host: "Inbox 44 · 11 on clio" |

## 3. The calls (§12.5)

### 3.1 Common rules

- **Signing.** Every request from the app is signed (C4), reads and the stream included. `/v1/ha/*` carry Home Assistant's secret instead (C7.3). In `loopback` mode a GET of one of the static routes of C0.7 (CC-78) carries nothing and passes unsigned, as the page must load before its key can sign: like `/v1/ha/*` it is told by the canonical path of the route that takes the request, so a path that no static route takes is a signed call however it is spelt.
- **Order of checks.** The gateway applies §12.7's order and stops at the first failure.
- **Caps** before authentication (§12.7 check 0): headers 8 KiB; bodies 64 KiB from the app, 8 KiB from Home Assistant, 4 KiB for pairing; requests per source address rate-limited, 300 a minute with bursts of 60, and at most 4 of one address with a body still being read, one more getting 429 `rate_limited` with `retry_after_s` 1. The 300 a minute with bursts of 60 are production's numbers and the default: a development gateway's `gateway.toml` may give `address_per_minute`, a whole number from 60 to 6,000, the requests a minute of one address, with bursts of a fifth of it in whole requests, which production's configuration refuses (C4.6). In `loopback` mode the source address is the client's address of C0.7 (CC-77), an IPv6 client's counted by its /64, for the rate and for the bodies in flight alike, and the numbers are the same; and before every one of these caps a request whose `Host` is not the listener's own authority is 404 `not_found`, counted by none of them (C0.7; CC-76). A head not whole within 10 s of its connection's opening or of the last response on it, and a body not whole within 10 s of its head, close the connection with no answer, as 10 s idle between requests does.
- **The limit for each device** (CC-77, with the client's address). In `loopback` mode each device has 600 signed requests a minute with bursts of 120, counted once a request is verified and its nonce taken, whatever address it came by: behind hera's nginx an address is what a header says (C0.7), and no header changes a device's key. One beyond is 429 `rate_limited`, its `{n}` and `retry_after_s` the whole seconds until one would be taken, which at this rate is 1, and spends nothing of the limit; its nonce is taken all the same, and it is sent again signed afresh, as every transmission is. A device's `sig` and `roster` keys count as the one device, and a pending device's `GET /v1/sync` is counted before its `device_pending` (C6.3). A request refused before its nonce, as one whose signature does not verify or whose nonce is replayed, spends nothing, and a pairing's `pair:` key is no device's and is not counted. The counts are kept in memory, one for each device, and start again at a restart. The paced reads of C3.2 stand beside it, each on its own budget: a read is counted here first and by its pace after. In `addresses` mode there is no such limit.
- **Holds** (CC-17). Every held write (C3.3, C3.4) carries `hold_ms`, an integer from 0 to 10,000 (the 0-to-5 s setting, doubled while VoiceOver runs), and answers **202** with:

  ```json
  {"hold_id": "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b", "due_at": "2026-11-07T22:20:08.123Z",
   "op": "answer", "target": "qna:2b3b5c56de32",
   "answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "message_id": null, "replayed": false}
  ```

  - A hold of 0 takes effect at once, and its id still comes back.
  - A replay (below) whose hold is no longer stored, as one pruned after it was applied, carries `due_at` `null`. The app then shows no Undo and no countdown: an answer settles by its receipt, and any other write ends there.
  - Only the device that placed a hold can cancel it; to any other, it is unknown.
  - Holds are persisted with their due times. A gateway restart drops every hold still pending, as `dropped` with `Not sent: gateway restarted`, and the item returns to the stream (UX-16).
  - If the item resolves during the hold, the hold is dropped, and the receipt and the strip say why (§6.8).
- **Idempotency** (§4.9; CC-18).
  - `answer_id`, `message_id` and `resend_id` are keyed by device and id.
  - An *accepted* request (202) binds an id for its replay. A refusal that the gateway records binds the id too, to what it refused ("The first record binds", below): the app sends the same request again under the same id, as it must after `confirm_control` or `confirm_command`, whose answer changes `confirm` or `as_command` and no part of the binding tuple, and as its outbox does after a pause's 503 or the rate's 429. A request that it corrects in a part of the tuple, another choice, another text or a later digest, is another request and goes under a new id (amended 2026-11-27: until then a refusal bound nothing, and a corrected request went again under the same id).
  - Once bound, a request with the same id and the same binding tuple replays: 202, the call's own 202 body with `"replayed": true`. An answer's, a reply's and a held chat's carry their current receipt (C3.3), and a held chat's its `chat_id` again, so that an app whose first 202 was lost still opens the chat; a message's carries none, since a message's 202 has none (C3.4). The same id with a different tuple gets **422** `idempotency_mismatch`. Idempotency is checked after the body's shape and the switches (§12.7 check 3 before check 4): the kill switch, the breaker and the copy's pause of the call's path, and for an answer, a Reply and a held Chat the session's pause and its host's reach. So a replay while one of them stands gets that refusal, its 503, and its 202 only once it is lifted.
  - The binding tuples are: for an answer, item id, `choice`, `condition`, `display_digest` and `path`; for a message, chat id and `text`; for a reply, item id, `text` and `display_digest`; for a held chat, item id, `text` and `display_digest`; for a resend, chat id and the original `message_id`. A reply's and a held chat's `message_id` share the device's id space with its messages.
  - Every transmission is signed afresh, with a new `nonce` and `created`, even when it repeats a body.
  - **The first record binds** (the fix wave of the web client's parity pass, 2026-11-27; the whole-branch review's G1). An `answer_id`, a `message_id` and a `resend_id` are bound by the first record of the audit that names the id in the signing device's name, whatever that record's verdict. Each refusal of one of the five calls by its handler is recorded (§12.9), and from the moment the body is read in its form the refusal's record keeps the hash of the binding tuple it refused, `binding_sha256` (CC-18), a hash and never text, in its body, which stays on hera (C4.5). Where the gateway holds no accepted request under a request's id, it looks for that first record, in idempotency's place in the order of the checks, after the body's shape and the switches:
    - no record names the id: the id is new, and the request goes on to its checks;
    - a record of the same call whose hash is the request's own: the request is the one refused before, sent again, and goes on to its checks, so that John's own answer or text is taken once what refused it is lifted; unless any record that names the id in the device's name is no refusal's, as an accepted write's own and its hold's `hold-place` are, which spends the id: the request was accepted since and its row is gone, and it is 422 `idempotency_mismatch`, recorded as such, with nothing held and nothing sent (W7's Task 61, 2026-11-28). A refusal's record never spends an id, whatever it refused and whatever call it was of, so that a stranger's refused tries under the id cannot shut out the device's own request sent again;
    - a record of another call, one whose hash is another tuple's, or one that keeps no hash: 422 `idempotency_mismatch`, recorded as such, with nothing held and nothing sent.

    A record keeps no hash where the body could not be read in its form, a key out of its type or `hold_ms` out of its range, 400 `malformed` or 422 `invalid_hold` with the id itself in its form, which spends the id; and where it is the record of an accepted write, its hold's `hold-place` or its own. Every later refusal keeps one, a held Chat's 400 `malformed` for a body that does not fit the item's via among them. So an id whose accepted request the gateway no longer holds, its row deleted 30 days on once its item has left the stream (§12.9), is spent as well and takes no request again, where before it would have been taken as new: by the third case where the acceptance's record is the id's first, and by the second case's exception where it follows the record of a refusal of the same request. An id is its device's: the same id in another device's record binds nothing. A refusal that is not recorded, one made before the handler (the caps, the signature, the limits), names no id and binds none. The reason is the device's own check (C2.4). A sync serves a device the ids of its own records, a refused answer's and a refused message's among them, and the device's journal holds each as its own for 30 days; an id that a refusal had bound to nothing would let a holder of a copied key answer any item, or type any text into a session, under it, in the device's name and with no alarm. What is left is a request of the same binding tuple as one that the device signed and the gateway refused, sent once more under its id while refusals alone name it: the same answer to the same item at the same digest, or the same text to the same chat, with what is no part of the tuple as its sender sets it, `confirm`, `as_command`, `outbox` and `hold_ms` among it. The gateway takes it once what refused it no longer stands, and no alarm is raised while the device's journal holds the id; it stays takeable for as long as a refusal's record names the id, which is the audit's year (§12.9), whatever the app has since done with the request, as where its outbox gave it up after 600 s and John discarded it. It is the second thing left to a copied key with no alarm, beside presence (C2.4), and revoking the device ends it.
- **The write's id** (CC-96; John's decision of 2026-11-23, J54). Every signed write that is no answer and no message names `write_id`, a lowercase UUID v4 of the device's making (C0.5), new for each write: in its body, `POST /v1/items/{item_id}/more`, `/drop` and `/read`, `POST /v1/items/read`, `POST /v1/chats/{chat_id}/done`, `POST /v1/stewards/{name}/digest`, `POST /v1/decisions/{steward}/{decision}/undo` (C3.3, C3.4), `POST /v1/router/approve` and `POST /v1/builds/approve` (C3.5), `PUT /v1/push/subscription` and `POST /v1/push/test` (C7.10), and, since 2026-11-27, a chat opened without a hold, `POST /v1/chats` and `POST /v1/items/{item_id}/chat` in its unheld form (C3.3, C3.4); and in its query, as `?write_id=<uuid>`, the two that send no body, `DELETE /v1/holds/{hold_id}` (C3.3) and `DELETE /v1/push/subscription` (C7.10).
  - A write that names none, or one that is not a lowercase UUID v4, is 400 `malformed`, with the body's shape and before `invalid_hold`: a body without the key, since a key the body lacks reads as `null` (C0.2), and a query that lacks it or names it twice.
  - It is no idempotency key: nothing is bound to it, no request under it replays, and a 202 does not carry it.
  - **An id is spent by the first record that names it.** A write whose `write_id` a record of the audit already names in the signing device's name, whatever that record's op and its verdict, an accepted write's, its hold's or a refusal's, is 400 `malformed`, at the same first check as an id out of form and before anything else of the write is read; where the call records its refusals, that refusal's record names the id once more. An id is its device's: the same id in another device's record spends nothing. The reason is the device's own check (C2.4). A sync serves a device the ids of its own records, so a holder of a copied key reads them there, and a write sent under one of them would name an id that the device's journal holds and raise no alarm. So the app makes a new id for every call it builds, a write tried again after a refusal or after an answer that was lost among them, and never sends one twice. An id that no record names is not spent, and no sync serves one: that of a write refused before its id was read in its form, and those of web push's calls that record nothing (C7.10). An id is spent for as long as a record names it, which is the audit's year (§12.9).
  - The gateway keeps it, with the device, in the audit records it writes of that request, the write's own, accepted or refused, and its hold's `hold-place`, and a sync's summary serves it (C2.4). A refusal's record names it where the request names one in its form, as an answer's names its `answer_id`.
  - The device writes it into its journal before it signs the request, as it does an answer's and a message's id (§12.9), and holds every record of the audit that names it to that journal (C2.4).
  - These name none. An answer, a reply, a held chat, a message and a Send again each sign under their own `answer_id`, `message_id` or `resend_id`. A pairing, `POST /v1/presence`, `POST /v1/refresh`, the roster's calls and every read are as they were: a record of one of them in a device's name names no id for its journal, and presence leaves no record at all (C2.4).
- **One answer wins** (§4.9). A different answer to an item already claimed, held or decided gets **409** `already_answered` with:

  ```json
  {"error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"}, "retry_after_s": null},
   "winner": {"by": "discord", "device_id": null, "via": null, "choice": "2", "at": "2026-11-07T22:19:58.000Z"}}
  ```

  `winner.by` takes Answer's `by` values (C1.2). The gateway reads it from the router's `reply` prefix (C8.1), from DECISIONS.md, or from its own store. An item held by a pending write of John's that carries no answer, a Mark read, a batch of notices read or Done for now, names that write as its winner: `by: app`, its device, the time it was placed, and no choice. A Reply that wins, and a Chat on a menu, win with no choice either: the row each chose, "Type something." or "Chat about this", is no option the card showed, so the winner's line names no key (C11.0), as the history's reason names none (C8.8). A No, then chat wins with the key of the dialog's No.

| Call | Key | Held | Success |
|---|---|---|---|
| `POST /v1/pair` | `pair:` key, or `<device>.sig` to rekey | no | 202, C6 |
| `POST /v1/devices/{device_id}/approve` | roster | no | 200 |
| `POST /v1/devices/{device_id}/revoke` | roster | no | 200 |
| `POST /v1/breaker/reset` | roster | no | 200 |
| `GET /v1/sync` | sig | | 200, C2.4 |
| `GET /v1/stream` | sig | | 200 SSE, C2.4 |
| `POST /v1/presence` (CC-16) | sig | no | 204 |
| `GET /v1/items?state=open` | sig | | 200 |
| `GET /v1/items?ids=` | sig | | 200 |
| `GET /v1/items?tag=` (CC-84) | sig | | 200 |
| `GET /v1/items/{item_id}` | sig | | 200 |
| `GET /v1/history` | sig | | 200 |
| `POST /v1/items/{item_id}/answer` | sig | yes | 202 |
| `DELETE /v1/holds/{hold_id}` | sig | | 200 |
| `POST /v1/items/{item_id}/reply` | sig | yes | 202 |
| `POST /v1/items/{item_id}/more` | sig | yes | 202 |
| `POST /v1/items/{item_id}/drop` | sig | yes | 202 |
| `POST /v1/items/{item_id}/chat` | sig | where it types (C3.3) | 200; 202 when held |
| `POST /v1/items/{item_id}/read` | sig | yes | 202 |
| `POST /v1/items/read` | sig | yes | 202 |
| `POST /v1/chats` | sig | no | 200 |
| `GET /v1/chats/{chat_id}/messages` (CC-21) | sig | | 200 |
| `POST /v1/chats/{chat_id}/messages` | sig | yes | 202 |
| `POST /v1/chats/{chat_id}/messages/{message_id}/resend` | sig | yes | 202 |
| `POST /v1/chats/{chat_id}/done` | sig | yes | 202 |
| `POST /v1/stewards/{name}/digest` | sig | yes | 202 |
| `POST /v1/decisions/{steward}/{decision}/undo` | sig | yes | 202 |
| `GET /v1/router` | sig | | 200 |
| `POST /v1/router/approve` | sig | no | 200 |
| `GET /v1/builds` | sig | | 200 |
| `POST /v1/builds/approve` | sig | no | 200 |
| `POST /v1/refresh` | sig | no | 202 |
| `GET /v1/fleet` (CC-22) | sig | | 200 |
| `GET /v1/sessions?ids=` (CC-53) | sig | | 200 |
| `GET /v1/sessions/{session_id}` (CC-54) | sig | | 200 |
| `GET /v1/sessions/{session_id}/pane` | sig | | 200 |
| `GET /v1/stewards/{name}` (CC-55) | sig | | 200 |
| `GET /v1/push` (CC-89) | sig | | 200, C7.10 |
| `PUT /v1/push/subscription` (CC-89) | sig | no | 200, C7.10 |
| `DELETE /v1/push/subscription` (CC-89) | sig | no | 200, C7.10 |
| `POST /v1/push/test` (CC-89) | sig | no | 202, C7.10 |
| `POST /v1/ha/answer` | HA secret | no | 202, C7.3 |
| `POST /v1/ha/report` | HA secret | no | 200, C7.4 |
| `GET` the static routes of C0.7 (CC-78), in `loopback` mode | none | | 200 |

### 3.2 Reads

- **`GET /v1/items?state=open`** returns `{"items": [Item], "head": <seq>}`: snapshots, text withheld for Positron items, `context` `null`.
- **`GET /v1/items?ids=<id>,<id>`**, at most 50 ids, returns `{"items": [Item]}` with the text set (`withheld: false`) and `context` `null`: the rows on screen (§13.13).
- **`GET /v1/items?tag=<tag>`** (CC-84; the design of 2026-11-16, 5.6 row 17), `<tag>` a tag of C7.1, 16 lowercase hex characters, returns `{"item": Item}`: the item that the store holds under that tag, in any state. It is the snapshot form, `context` `null` and, for a Positron item, the text set withheld (`withheld: true`), so that the calls which return a Positron session's words stay C1.6's six: a page that was opened by a tag finds its item by this read, and then loads it whole by its id (`GET /v1/items/{item_id}`), as it always does. The query of `GET /v1/items` names exactly one of `state`, `ids` and `tag`: a `tag` given twice, given beside either of the others, or not 16 lowercase hex characters is 400 `malformed`, and spends no read. Then one item read is spent (below). Then a tag that is no stored item's, the summary's (C7.1) among them, is 404 `unknown_tag`, the intake's code (C7.3). Both listener modes (C0.1) serve it.
- **`GET /v1/items/{item_id}`** returns `{"item": Item}`, whole, context included. 404 `not_found`.
- **`GET /v1/history?since=<timestamp>&q=<text>&limit=<n>&cursor=<opaque>`** returns `{"items": [Item], "next_cursor": <string or null>, "head": <seq>}`: the items out of the stream that carry a `reason`, newest `reason.at` first and ties by id, the greater first, `limit` 1 to 200 (default 100). `since` and `q` are optional: with no `since` the page reaches back to the oldest item kept. `q` searches on hera, Positron text included, and the results are withheld snapshots like any other. `next_cursor` is `null` on the last page, and a `cursor` not in the form this call gives is 400 `malformed`.
- **`GET /v1/chats/{chat_id}/messages?before=<seq>&limit=<n>`** (CC-21) returns `{"messages": [ChatMessage], "more": <bool>}`, newest first, `limit` 1 to 200 (default 100), with the text set. A message's place is its `at`, ties by `seq`, since a change to a message gives it a new seq and keeps its `at`; `before` is the seq of one of the chat's messages as the device read it, and the page holds the newest of those placed before that message. It is the only source of a Positron chat's messages, and the app's way to refill a chat after a resync.
- **`GET /v1/sessions/{session_id}/pane`** returns `{"session_id", "text", "captured_at", "lines"}`. The pane is masked, read-only, and refreshed by the app every 2 s while shown (§6.9). Errors: 404 `not_found` for a session the catalog does not list; 503 `host_unreachable` when its host's last listing failed or the capture fails; 429 `rate_limited` beyond the pace below, and, with `retry_after_s` 1, while the device's previous capture is still in flight.
- **`GET /v1/fleet`** (CC-22) returns the dashboard's snapshot, `{"fleet_rev", "at", "sources", "hosts", "sessions", "conductors", "topics"}` (C3.7). Its `conductors`, `[Conductor]`, are how the app finds the director and the stewards to chat with (§7.8). `fleet_rev` counts from 1 at the gateway's start and grows by one whenever the snapshot's content changes (C3.7); it is kept in memory, so a restart begins it again. A Conductor is `{"name", "role" ("director" or "steward"), "session_id", "title", "host", "topic", "text_version", "text_ok", "answers_enabled", "running", "chat_id"}`. A steward's `text_version` is its `steward-state.json`'s, `text_ok` says whether its own `CLAUDE.md` carries its version line (C8.5), and `answers_enabled` is C8.5's readiness; `text_version` and `text_ok` are `null` for the director and for a steward whose files were not read. The conductors are those that `agent-deck conductor status` names, which says too whether they are enabled; each one's session is the session of hera's listing that agent-deck names that conductor's, the one into which the gateway types its sends, and its `title` (the director's), `host` and `running` are that session's; a conductor with no such session, and every conductor while they are not enabled, has `session_id` and `chat_id` `null`. A Conductor with no session has `title` its name and `host` the gateway's own name; `session_id` and `chat_id` are `null` and `running` is false. A Conductor's `chat_id` is `chat:<session_id>` whether or not the store holds that chat: it is the id the chat has, or will have once `POST /v1/chats` opens it (C3.4), and does not say that a chat exists; its Session's `chat_id` (C3.7) is that id only once the store holds the chat, so the two rows of one session can differ. Each Conductor adds `steward`, a steward's own fields, `null` for the director (C3.7). A conductor that is neither the director nor a steward is no Conductor: it is served among the sessions, its `role` `conductor` (C3.7).
- **`GET /v1/sessions?ids=<id>,<id>`**, the on-screen read, returns the said line and the doing text of the rows on screen; **`GET /v1/sessions/{session_id}`**, a session's detail, adds its whole last response; **`GET /v1/stewards/{name}`**, a steward's detail, adds its members, its newest decisions and, on request, its DIGEST.md (C3.7).
- **Paced reads** (§13.9), per device, the budgets kept in memory: the four item reads (`?state=open`, `?ids=`, `?tag=` and `/{item_id}`) at 30 a minute, a minute's worth at once; the history's pages at 10 a minute likewise, on a budget of their own, since a search reads every item out of the stream; the pane at 30 a minute likewise, on a third budget, never two within a second; the on-screen read (`GET /v1/sessions?ids=`) at 30 a minute likewise, on a fourth; and the two details (`GET /v1/sessions/{session_id}` and `GET /v1/stewards/{name}`) at 30 a minute likewise, on a fifth, so that an inspector that follows the selection (§11) never spends the item reads. A read beyond its budget is 429 `rate_limited`, its `{n}` and `retry_after_s` the whole seconds until it would be taken, and spends nothing. Sync, the stream, a chat's messages and the fleet are not paced.
- **`GET /v1/router`** returns:

  ```json
  {"approved": {"commit": "<40 hex>", "approved_at": "<timestamp>", "approved_by": "terminal"},
   "head": "<40 hex>",
   "commits": [{"commit": "<40 hex>", "subject": "fix(discord): route contextual prose questions into source discussions", "at": "<timestamp>"}],
   "files": [{"path": "director/direct_threads.py", "approved_sha256": "<64 hex>", "head_sha256": "<64 hex>", "diff": "<unified diff>", "diff_truncated": false, "diff_altered": false}],
   "drift": {"files": false, "stores": false}}
  ```

  `files` covers the vendored modules of the copy (§12.1, C8.7). Each diff is capped at 256 KiB. A file that one side lacks, as `command_judge.py`, `turn_reader.py` or `heartbeat_wake.py` where the approved commit or the head does not hold it (C8.7), has `null` for that side's hash: `approved_sha256` for a file added since the approval, or one the copy was approved without though its commit holds it (C8.7), `head_sha256` for one removed. A file that the approved copy lacks and the head holds is shown whole: its diff is the head's file as one added, taken from the empty tree and not from the approved commit, since the commits after that one may change a part of the file or none of it. A file that neither holds is not listed. The repository is the conductor's; in development it is the stand-in under the state directory once `dev-fleet review` has made one (C4.6; CC-94), which holds the conductor's commits by reference and the fleet's own.
- **`GET /v1/builds`** returns `{"approved": {…}, "head": "<40 hex>", "commits": […], "diff": "<unified diff>", "diff_truncated": <bool>, "diff_altered": <bool>}`: the app repository since the last approved commit (§14.3).
- **A review's diffs**, the router copy's and the builds', run from the approved commit to `head`, but for a file that the approved router copy lacks, which is shown whole (above), and are the sanitizer's output, since sessions write them (C0.4), with each code point that the sanitizer removes shown in its place as `⟨U+XXXX⟩`, so that a change made of nothing else shows as two lines that differ; where an escape would split a credential that the sanitizer masks whole, the diff is the sanitizer's own, the code points removed. `diff_altered` is `true` when the sanitizer changed the diff, masking a span or removing a code point, or when git's diff runs past 1 MiB, which is cut before it is sanitized, or is not UTF-8. The phone approves only a review's `head`, and only while no diff of it is altered (C3.5); the terminal approves any commit.

### 3.3 Answers and item writes

**`POST /v1/items/{item_id}/answer`** (§12.4 A, §12.7). The body below is the one signed in vector S1:

```json
{"answer_id": "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "choice": "1", "condition": null,
 "display_digest": "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a",
 "given_at": "2026-11-07T22:20:05.123Z", "hold_ms": 3000, "outbox": false, "path": "screen"}
```

- `choice` is an enabled option's key.
- `condition` is only for a steward question: one line of at most 300 characters, which may only narrow the option. Anywhere else it must be `null` (422 `condition_not_allowed`).
- `path` is `screen` (the item screen, or an answer bar pinned in a chat), `swipe` or `keyboard`. A risky or protected item refuses `swipe` (422 `risky_path`).
- `outbox` is `true` when the answer waited offline (§9.5). A risky or protected item refuses `outbox: true` (422 `risky_outbox`).
- `given_at` feeds the strip ("Sending A, given 14:02 offline") and the audit.
- The 202 body is C3.1's, with `receipt` (C1.2) added; `receipt.state` is the `state` of §12.5's `{answer_id, state, hold_id}`.
- Refusals: §12.7 checks 1 to 8, as `item_changed`, `labels_differ`, `steward_not_ready`, `needs_pane`, `not_answerable`, `invalid_choice`, `choice_needs_pane`, `host_unreachable`, `already_answered`, `idempotency_mismatch`, `writes_disabled`, `breaker_tripped`, `router_drift`, `target_paused` and `device_rate`. Check 9, the owner's, runs after the hold, and its outcome arrives as the receipt (C11.2), never as an HTTP error.
- An `ask:` item's `choice` is one of its letters and its `condition` `null`. Its checks are these, the switches those of the `conductor` path, and after the hold its answer goes by the direct route, the option's label typed at the session's prompt (C8.12).

**CC-19.** A steward's answer with a condition travels on the answer call, as `choice` and `condition`, because it is an answer and takes the answer path's checks; it resolves the overlap in §12.5 between the answer call's `condition?` and the reply call's `choice`. The reply call therefore takes no `choice`.

**`POST /v1/items/{item_id}/reply`** (§6.9, §12.7) takes:

```json
{"message_id": "8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f", "text": "Rename the columns only; keep the index as it is.",
 "display_digest": "3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a", "hold_ms": 3000}
```

- It answers a card whose `escapes.reply` is enabled via `router-text` (C1.2). After the hold, the gateway calls the router with op `text` (C8.8), which chooses the menu's "Type something." row, types the text literally, checks the draft and presses Enter.
- `text` is one line of 1 to 2,000 characters (CC-24), the cap of a menu's text field until a capture of the real field sets another. Since the router refuses a `body` with a space at either end or two spaces in a row (C8.8), the gateway, once the text has passed its checks, trims its ends and makes each run of spaces one, before the hold: the item's `answer.text`, the history and the router's `body` hold the text so sent, while idempotency binds the text as the request carried it (C3.1).
- The 202 body is C3.1's with `op` `reply`, `answer_id` `null`, the `message_id`, and `receipt` (C1.2), whose `held` line is C11.2's `Replied · {title} · Undo`. The item turns `held`, its `answer` `{"by": "app", "path": "text", "answer_id": <message_id>, "choice": <the "Type something." row's number, as the router row's snapshot marks it at acceptance>, "text": <the text as sent>, "given_at": <the gateway's acceptance time>, …}`. The body carries no `given_at` and no `outbox`: a Reply is never written from the outbox (below).
- The checks, in this order (§12.7): the body's shape, `message_id` a lowercase UUID v4, `text` a string and `display_digest` of C5.1's form (400 `malformed`), and `hold_ms` (422 `invalid_hold`); the switches, as an answer's, in its order: `writes_disabled`, `breaker_tripped`, `router_drift` on the router's path, the session's pause, 503 `target_paused`, and the session's host, 503 `host_unreachable`; idempotency (C3.1); the item, 404 `not_found`, and one held, claimed or decided, 409 `already_answered` with the winner; an `escapes.reply` that is `null` or not enabled, 422 `not_answerable`, whatever its via; then one enabled via `steward-condition`, 422 `use_answer_bar`, since a steward's condition travels on the answer call (CC-19), and one enabled by any other via but `router-text`, 422 `not_answerable`; the digest, 409 `item_changed`; the text through the sanitizer of §7.4, 422 `empty_text` and `text_too_long` (`{n}` 2000), each judged on the sanitized text, before its ends are trimmed and its runs of spaces made one, a text of more than 16,000 characters as sent being `text_too_long` unread, and `one_line` for a line break or a tab (LF, CR, TAB, U+2028, U+2029 or any other character of Unicode category Cc), read in the text as John sent it, before the sanitizer turned CR into LF or removed VT, ESC and the other controls, and then 422 `placeholder_text` for a text that, as it would be typed, is exactly the field's own placeholder, `Type something.`, which the router could not tell from an empty field (C8.8); for a card of a steward's own session, the steward's grammar on the text as it will be typed, as a message to the steward's chat takes it (C3.4, C8.6): a line in its answer grammar is 422 `use_answer_bar`, and a control 422 `confirm_control`, with its `args.control` and `args.effect`, which this call cannot confirm, its body having no `confirm`, so that a control goes by the steward's chat; the row's mark: while the card's router row cannot be read, or its snapshot marks no "Type something." row, 409 `item_changed`, so that the app reads the item again, and this one counts nothing toward the breaker; and last the device's rate, 429 `device_rate`.
- The outcome arrives as the receipt (C8.8's table): `recorded` closes the item `answered`, reason `answered_text`; `refused` with `draft_mismatch` puts it back `open` in its run, nothing entered. Its `sending` receipt reads `Sending` (C11.0). Undo and a drop behave as an answer's, and John's text follows the rule below.

**`POST /v1/items/{item_id}/more`** takes `{"hold_ms", "write_id"}` (C3.1). It applies to steward questions only, before S2 and S3 too, since `more` answers nothing (§6.4). The gateway types `<q-id> more`, and the reply lands in the steward's chat.

**`POST /v1/items/{item_id}/drop`** takes `{"display_digest", "confirmed": true, "hold_ms", "write_id"}` (C3.1). It applies to steward questions whose steward has read S2 and S3. Without `confirmed: true` it gets 422 `needs_confirmation`. A `display_digest` out of C5.1's form is 400 `malformed`, and one other than the item's 409 `item_changed`. The gateway types `<q-id> drop`.

**`POST /v1/items/{item_id}/chat`** opens the chat that the item's `escapes.chat` names (C1.2; CC-46). The body's form, `{"write_id"}` alone or the held body below with its `message_id`, says which form the app showed; the item's current `escapes.chat.via`, which the display digest does not cover, must agree with it.
- **Via `conductor` or `discussion`** it types nothing, so it is not held. It takes `{"write_id"}`, the id of its own that its `chat` record names (C3.1; until 2026-11-27 it took `{}` and its record named none), and no other key, and returns 200 `{"chat_id": "chat:<session>", "created": <bool>}`. Its checks, in this order: a body with no `write_id` of C3.1's form, with one that is spent, or with any other key, 400 `malformed`; an unknown item, 404 `not_found`; an `escapes.chat` that is `null` or disabled, 422 `chat_unavailable`; a via that is now `router-chat` or `no-then-chat`, 409 `item_changed`, so that the app reads the item again; and a session, or for a steward question the steward's own session, that the catalog does not list, 422 `chat_unavailable`. A steward question opens its steward's chat, which this call, where the store holds none, makes `open` in its `rest` run, as the first reply to More or Digest makes it; any other item opens its session's chat, made when the store holds none as `POST /v1/chats` makes one, its route by C1.2's rule and out of the stream until John sends in it or the agent writes (C3.4); a `chat:` item returns its own id.
- **Via `router-chat` or `no-then-chat`** it types into the session's menu or dialog, so it is a held write, op `chat`, bound to the display digest:

  ```json
  {"message_id": "5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c", "display_digest": "<64 hex>",
   "text": "Run only the fast tests: pytest -q -m 'not slow'.", "as_command": false, "hold_ms": 3000}
  ```

  - `text` is `null` for `router-chat`, and `as_command` `false`; a `text` given to `router-chat`, or an `as_command` other than `false`, is 400 `malformed`. For `no-then-chat` `text` is John's text, what the agent should do differently: one line of 1 to 2,000 characters, as a Reply's, and none is 400 `malformed`; a text that is exactly the No row's placeholder words, `and tell Claude what to do differently`, with ` (esc)` after them or without, is 422 `placeholder_text`, as a Reply's `Type something.` is; `as_command` is a boolean, as a message's, and since the text may reach the session's composer by the direct route, text whose first non-blank character is `!` or `/` needs it `true`, else 422 `confirm_command`, as a message's (C3.4).
  - The checks are the reply's, in its order, from the body's shape on, with these changes: in place of `not_answerable`, an `escapes.chat` that is `null` or disabled is 422 `chat_unavailable`, one whose via is now `conductor` or `discussion` is 409 `item_changed` (the copy lost R6 or R8, the snapshot's marks changed, or the item closed, C1.2), and a card whose session the catalog no longer lists, so that its chat cannot be opened, is 422 `chat_unavailable` too, after which the via's own body is judged, `text` and `as_command` as above, 400 `malformed`, before the digest; and `confirm_command` follows the text's own checks, the steward's grammar following it for a `no-then-chat` on a card of a steward's own session, whichever way the text then travels, typed by the router or sent by the direct route, and whatever the chat's route. The row's mark is the via's own, `escapes.chat` for `router-chat` and `one_time.no` for `no-then-chat`, checked where the reply's is, after the body's and the text's checks and before the rate. Idempotency comes before the item's checks, so a replay answers as C3.1 says whatever the item's escapes now are.
  - The 202 body is C3.1's with `op` `chat`, `answer_id` `null`, the `message_id`, `receipt`, whose `held` line is C11.2's `Chat · {title} · Undo` or `No, then chat · {title} · Undo`, and `chat_id`, the session's chat, which the call makes when the store holds none, so that the app can open it at once. The item turns `held`, its `answer` `{"by": "app", "path": "chat", "answer_id": <message_id>, "choice": <the row's number>, "text": <text>, "given_at": <the gateway's acceptance time>, …}`; the body carries no `given_at` and no `outbox`.
  - **The chat during the hold.** A chat that the call makes holds no message and is out of the stream (`state` `done_for_now`, `stream` `null`, `reason` `null`, `chat.turn` `john`) until John sends in it or the agent writes, as one that `POST /v1/chats` makes (C3.4); an Undo, a drop or any refusal leaves it so, and puts no message into it. While the item is `held`, `sending` or `awaiting_confirmation`, a message to that chat, and a Send again of one of its messages (C3.4), is 409 `already_answered`, its winner the held Chat (C3.1), so that no text of John's reaches the open menu or dialog. A message or a Send again accepted before the held Chat, whose own hold falls due while the Chat is still under way, is sent nothing: its hold is dropped, the message reads `Not sent`, and a Send again's original offers Send again once more.
  - **After the hold**, under the session's lock, the gateway takes the session's identity (the launcher's `identity`) and a transcript baseline in continuation mode (the launcher's `transcript`, request `{"op": "snapshot", "mode": "continuation"}`), since the menu's or the dialog's turn is still open and a prompt-mode baseline could never match, there being no prompt; then it calls the router with op `chat` or `no-then-chat` (C8.8). The copy is checked before anything of it is run for the baseline, as before every write through it (C8.7): one that does not verify is not run, and the write is refused with nothing called. The baseline is kept with the write, so that whoever settles the write `recorded` has it: the call's own return, the row at a later tick after `awaiting_confirmation`, or the settle at a start (C8.8). A baseline that cannot be had does not stop the call: the router is called, and on `recorded` the chat takes no agent message from this write and its turn is John's.
  - **On `recorded`** the item closes `answered`, reason `answered_chat`, and nothing is bound. The gateway adds the item's `ask`, and for a permission dialog its `command.text`, as the chat's next agent message, `format` `plain`, at the time of the answer, so that the chat opens on the question (§6.9). That message carries no `ask` of its own: the chat's `ask` is `null` and its `quick_replies` empty (C1.2) until the session's next agent message asks something, so that no Yes or No stands under a question John has just answered. The baseline is kept as a row of the direct route with no prompt, op `chat`, its message the held Chat's `message_id` for a `no-then-chat` whose text the router typed and none for `router-chat`, and it is polled as the direct route's rows are, with `prompt` `null` (a continuation poll), under the same hour, five-minute late polls and day (C2.2): the session's next completed turn after the baseline joins the chat as the agent's message. That message is what the session said after John's write: the menu's or the dialog's turn was still open when the baseline was taken, and where the copy's reader gives the whole turn's text, what the turn had said by then with the rest after it, the gateway keeps the text that the baseline held and cuts it from the front of the reply, only where the reply begins with exactly that text, before it reads the reply's `ask`, chips and risk; a reply that does not begin with it, as from Codex's and Pi's readers, which give a turn's last message alone, is taken whole, and a session that said nothing more adds no message. While that poll waits, the chat's turn is the agent's; once it settles, joined or held by the copy, the turn is John's, a held poll adding no message. A `no-then-chat` whose text goes by the direct route keeps no such row: that send's own baseline and poll carry its reply.
  - **John's text for `no-then-chat`** is no message before the router records: until then it lives in the item's `answer.text` and in the app's own strip and sheet. On `recorded` with `body_typed` `true`, the gateway writes John's message (`from` `john`, `via` `app`, his `device_id`, `message_id` the call's) with delivery `sent` (`Sent; no reply matched yet`), its reply the continuation poll's turn, which brings the chat back to the stream, unread and no longer parked, when John put it down with Done for now meanwhile, as the reply to any message of his does (§7.3), where the turn after a `router-chat`, which carries no message of his, joins the chat where he left it; where the write has no baseline, so that no poll could match a reply to the text, the message is written `held_no_reply` (`Held: no reply yet; check the session`) at once (C2.2). With `body_typed` `false`, it writes the message `sending` and hands it at once to the direct route (C8.6), whose outcome it takes (C2.2). A message so written that a start finds still `sending`, with no row of the direct route naming it, is settled `held_unsent`, with Send again, and never sent by the gateway itself. A `no-then-chat` that the gateway settles `recorded` from the router's row rather than from R8's own stdout (C8.8) takes its `body_typed` from the row: `true` when the row's `reply` is the write's own `message`, its status `recorded` or `awaiting_confirmation`, and its `result` holds the words `with typed text`, and John's message is then written as for `true` above; in any other case the gateway cannot tell whether the text went in, and writes John's message `held_uncertain` (`Held: input may have landed; check the session`), never `held_unsent`, and never sends it by itself. The chat's messages are written when the item closes; where they were not, the write having failed or the gateway having stopped between the router's record and it, or the row having recorded while the call was still out, the gateway writes them at its next tick or start by the row's word, as a write settled from the row: no held Chat that closed its item `answered` is left without its chat, and John's text is in a message. Every other outcome writes no message: an Undo, a drop, a refusal, `draft_mismatch` included, `awaiting_confirmation` until its row settles, and `unconfirmed` or `uncertain`, which leave the item `uncertain` with its `answer.text`.
  - The reply to a `no-then-chat`'s text, by either path, is never marked `after_other_input` (C2.2) for the dialog's own interrupt record, Claude's `[Request interrupted by user for tool use]`: the row that carries the text, the continuation's or the direct-route send's, is marked as following the gateway's own write, and its reply is compared with no earlier request, since the gateway cannot name by its id the request that the router's write made; the request that the row's own poll learns still serves the comparison of the next send to the session.
  - Every other outcome is an answer's (C8.2's table, C8.8's).

**A Reply's and a held Chat's text in the app.** Neither a Reply nor a held Chat ever waits in the outbox, whatever the item's risk. Offline, or when the call comes back with no answer, the app refuses it at the tap with C11.7's `Not sent · Send`, keeps the text in its sheet (in memory only for a Positron item, C1.6), and sends it again only on John's tap, under the same `message_id` only while the item, its `display_digest` and the text are unchanged: an edited text takes a new `message_id`, since the id binds the text too (C3.1), and the same id with another text would be 422 `idempotency_mismatch` had the first send been accepted after all. After 409 `item_changed` the app reads the item again (`GET /v1/items/{item_id}`) and keeps the text: its sheet shows, and John's next tap sends against, the item as it then stands, under the same `message_id` only while the digest and the text are unchanged. On an Undo, a drop, or a receipt `refused` (`draft_mismatch`, `changed`, `item_changed` and the rest), the app puts John's text back in the item's Reply or No, then chat sheet as an unsent draft; after `unconfirmed` or `uncertain` it does not, since the text may have been entered. A text that the gateway refused is never sent again by the app on its own.

**`POST /v1/items/{item_id}/read`** takes `{"read": true, "reason": "read", "hold_ms", "write_id"}`, with `reason` either `read` or `noise` (Not a question, §6.10), or `{"read": false, "reason": null, "hold_ms", "write_id"}` to mark an item unread from the history, each with its `write_id` (C3.1). An unread of an item held or being sent gets C3.1's 409 `already_answered` with the winner; otherwise an unread of an item no longer marked read, which changed since the history showed it, gets 409 `item_changed`. A `chat:` item gets 422 `use_done`. An unread of an `ask:` item whose declaration has ended (C8.12) gets 409 `item_changed` too: its session asks the question no more, so the item stays marked read, in the history, and one whose declaration ends while its unread is held is left marked read when the hold falls due.

**`POST /v1/items/read`** takes `{"ids": [<id>], "hold_ms", "write_id"}` (C3.1): at most 200 notices in one operation, with one hold and one undo (UX-11). A non-notice in the list refuses the whole call, 422 `notices_only`.

**`DELETE /v1/holds/{hold_id}?write_id=<uuid>`** returns 200 `{"hold_id", "state": "cancelled", "op", "target"}`. It sends no body, so the undo's own `write_id` (C3.1) is its query's: a query that does not name it once and in its form, or that names one spent already (C3.1), is 400 `malformed`, before the hold is looked for, so that an undo sent again names a new id. Once the hold has taken effect it gets 409 `hold_applied`; an unknown hold, or another device's, gets 404 `hold_not_found`. The record of an undo, `hold-cancel`, names the undo's `write_id`, and for the hold of an answer that answer's `answer_id` beside it.

### 3.4 Chats, stewards and decisions

- **`POST /v1/chats`** takes `{"session": "<agent-deck session id>", "write_id"}`, the first the design's name for the field and the second the id of its own that its `chat` record names (C3.1; since 2026-11-27), and returns `{"chat_id", "created"}` (§7.8; CC-45). A body with no `write_id` of C3.1's form, or with one that is spent, is 400 `malformed`, before the session is read. Any session the catalog lists, hera's or a remote's, opens its chat, `chat:<session>`, the one the store holds, else one made now: a conductor's or a steward's as its conductor (§7.8; `executors.conductor.new_chat`: its conductor's name and, for a steward, its topic), any other session's with source `conductor`, its route `discussion` where the director has bound an active discussion for the session, else `conductor`, the direct route, with no binding (C1.2). A chat made by this call, or by C3.3's Chat on any item but a steward question, holds no message and is out of the stream (`state` `done_for_now`, `stream` `null`, `reason` `null`, `chat.turn` `john`) until John sends in it or the agent writes (§7.8: it counts as unread only once the agent replies); Chat on a steward question makes its steward's chat `open` in its `rest` run, as the first reply to More or Digest makes it (C3.3), where this call makes the same chat empty; an existing chat is returned as it stands. Leaving an empty chat writes nothing. It types nothing, so it is not held. A session id out of C0.5's form is 400 `malformed`, and a session the catalog does not list gets 422 `chat_unavailable`.
- **`POST /v1/chats/{chat_id}/messages`** takes:

  ```json
  {"message_id": "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "text": "Append speed most, size least. Keep it greppable.",
   "as_command": false, "confirm": null, "hold_ms": 3000, "shown_message_id": "m-48213"}
  ```

  - `text` has 1 to 4,000 characters (CC-24).
  - `shown_message_id` says what the chat showed when John sent (CC-74): the `message_id` of the newest agent message that the chat listed at the tap, of Send or of a chip, by the order in which a chat lists its messages (`at`, then `seq`), a divider and a line of other input being no agent's message; `null` when it listed none. The app takes it at the tap and keeps it with the message: the outbox stores it from the time of the tap, and every send of the entry carries that value, however long after the tap and whatever the chat has taken since. An entry that the outbox kept from a build that named no message holds no value and is sent with `null`, never without the key: in a chat that a discussion binds it is captured as `other`, handed over so and held (below; C8.4), as any message that names none, and is never put to a message that came after its tap, nor typed by the direct route. A message for which the gateway asks a confirmation (422 `confirm_command` or `confirm_control`, which binds nothing, C3.1) and which John then confirms goes again under its id with the value taken at the tap that first sent it: the confirmation's tap takes no new one. A text that came back to the composer and is sent from it again goes with the value of that new tap, under a new id or, after a send that may have reached hera, under the id it kept. It is `m-` and a seq (C2.2), `^m-[1-9][0-9]{0,18}$`, or `null`; anything else is 400 `malformed`. A body without the key is accepted, as a build of the app that does not name the message sends it, and here a missing key is not read as `null` (C0.2): the two are captured differently (below). The key is no part of the message's binding tuple (C3.1), so a replay is answered as its first acceptance was and changes nothing of what that acceptance captured.
  - A chat whose `chat.route` is `pane` takes no text: 422 `needs_pane`. While a held Chat on an item of the chat's session is `held`, `sending` or `awaiting_confirmation`, a message to the chat is 409 `already_answered`, its winner that Chat, and one already in its hold is not sent when the hold falls due (C3.3). The text goes to `chat.binding` (route `discussion`) or into the session by the direct route (route `conductor`, C8.6), and in a chat whose route is `discussion` by the direct route too where it is a reply under a message that the director does not hold (below). On the direct route, a session whose host's last listing failed refuses the message, 503 `host_unreachable`, before the hold, a check placed after the chat's checks and before the text's. When the send comes (C8.6), a Claude session that is working takes the message into its composer, where Claude queues it for the end of its turn: the message reads `Queued; the session is working`, and its reply is matched as any sent message's. A session that agent-deck refuses before typing takes nothing, and the message reads `Not sent: the session is working`, or `Not sent: a menu or a draft is open in the session`, with Send again (C2.2, C11.4).
  - A chat with a Positron session takes text like any other: its messages are withheld in every stored and pushed form (C1.6), and the app sends to it only while hera answers, never from the outbox. A message that waits in the outbox when its chat turns Positron leaves it, unsent, for the chat's composer (C1.6).
  - Text whose first non-blank character is `!` or `/` needs `as_command: true`, else 422 `confirm_command` (§7.4), whatever the session's tool: Claude's, Codex's and Pi's composers each take such a line as a command, and a tool the gateway does not know by name is gated too.
  - To a steward, text in its answer grammar gets 422 `use_answer_bar`. A control (C8.6) gets 422 `confirm_control`, with `args.control` and `args.effect`, unless `confirm` names that control.
  - The 202 body is C3.1's, with `message_id`.
  - **What the gateway captures** (the handover; CC-74). For a message accepted in a chat whose route is `discussion`, whichever route then carries it, the gateway settles in the transaction that accepts it, and never after, what the chat showed, as the director's own name for a question (C8.4's `shown`), and keeps it in its store with the accepted write, in the row that binds the write's id (C3.1), as that row's `shown`. Nothing that the chat takes during the hold changes it, and nothing reads the chat for it again at the hold's end or after a restart.
    - The message named is the message of this chat whose `message_id` is `shown_message_id`. For a body without the key it is the chat's newest agent message in the gateway's own store at acceptance, by the order in which a chat lists its messages. One message is never named so, a message shown after a hold (C8.3): where the chat's newest agent message is one, a body without the key names nothing, neither that message nor the one before it, which the session may have moved past, and is captured as `other`. After a hold that followed a send the director types a reply only where it names a message that was made after the hold, as the message shown for that hold is, the name being its proof that the reply was written after the hold (C8.4). The gateway's own newest at acceptance is no such proof: a body may have waited in an outbox since before the message was shown, and so may a reply typed under a notification (C7.3). Only `shown_message_id` names a message shown after a hold.
    - Its name goes by the row it was read from (C8.3): `opening:<discussion>` for a discussion's opening question; `answer:<event>` for the session's reply to the turn of that event; `later:<discussion>:<digest>` for a later message; `shown:<discussion>:<digest>` for a message shown after a hold. Every other case is `other`: a message that came any other way, as a reply of the direct route's, a prose question's page, a declared question's response and the line of a held Chat; a `shown_message_id` of `null`; an id that names no agent message of this chat; and, without the key, a chat that holds no agent message or whose newest agent message is one shown after a hold. The gateway checks the name against C8.4's pattern before it keeps it, and captures `other` for one that does not match, as that of a reply whose turn's event the store holds in neither of C8.4's forms, so that no capture is ever refused as `bad_request`.
    - The discussion in a name is the message's own, whatever the chat binds at acceptance: the name of a post of another discussion than the turn's is handed over as it is, and the director holds the turn (C8.4).
    - With the name the row keeps its `kind`, settled in the same transaction, by which the message is routed (below) and the gateway's log counts (C8.4). For a name of the director's: `another_discussion`, where the named message's `binding` is not the discussion that the turn goes to, the chat's binding at acceptance or, for a Send again, the original's; else `own_discussion`. For the name `other`, one of five, which say why nothing of the director's is named: `not_directors`, where the message named is an agent message of this chat that came by a row that is none of the director's, as a reply of the direct route's (the source key `reply:send:<send>`), a prose question's page, a declared question's response and the line of a held Chat, and is the chat's newest agent message at acceptance, by the order in which a chat lists its messages; `not_newest`, where it is such a message and the chat has taken an agent message since; `none`, for a `shown_message_id` of `null` and, without the key, for a chat that holds no agent message and for one whose newest agent message is a message shown after a hold; `unknown`, for an id that names no agent message of this chat; and `unnamed`, for a message of one of the director's rows, an opening, a turn's reply, a later message or a message shown after a hold, whose name C8.4's pattern does not match. A row accepted before 2026-11-15 keeps the kind `other` for each of the five. The row is marked as handed over by the submit that sends the fourth key (C8.4), before the launcher is called; a row that no such submit marked, as one whose turn went to a copy without the handover and one that the direct route carried, is logged nothing.
    - In a chat that no discussion binds nothing is captured and nothing is handed over; the key's form is checked all the same.
  - **A reply under a message that the director does not hold goes by the direct route** (CC-75; John's decision of 2026-11-15, which takes the place of the coordinator's ruling that such a reply was held). In a chat whose route is `discussion`, a message whose capture is of the kind `not_directors` could be bound to no question of the discussion, and its words are not a turn of it: the gateway carries it by the direct route (C8.6), typed at the session's prompt as in a session with no discussion, and submits nothing to R2 for it.
    - It applies only while the approved copy carries the handover (C8.9), as the gateway's record of the copy says at acceptance. Without the marker nothing is routed by a capture: the message goes to its discussion with three keys and is bound by the rule that needs no handover (C8.4), as before.
    - Only that kind goes so. A message of any other kind goes to its discussion with what was captured: one that names a question of the director's is bound or held by the director's own check, as superseded or as not this discussion's (C8.4), and one of the kinds `not_newest`, `none`, `unknown` and `unnamed` is handed over as `other` and held, `Held: nothing sent` with Send again. So a `null`, an old outbox entry among them, and a reply under a page that the session has since spoken after, are never typed by the direct route.
    - The kind is settled before the route's checks, which are then the direct route's own, each in its place in the order above: the `conductor` path's pause in place of the `discussion` path's (503 `router_drift`), 503 `host_unreachable`, and to a steward's session the steward's grammar (422 `use_answer_bar`, `confirm_control`); 422 `needs_pane` for a copy that lacks R2 is the discussion route's and is not asked of it. The read that settles it and the accepting transaction see one state of the store.
    - The message is stored with `binding` `null`, as every message of the direct route's (C2.2), and its row keeps the route `conductor` with the capture. A replay of its id is checked on the path of the route that its row keeps, and captures nothing anew, whatever the chat has taken since. Its delivery is the direct route's (C2.2, C8.6), its reply joins the chat as any reply of that route does, and its Send again is the direct route's (below). While it waits for its reply the chat's `turn` is `agent` (C1.2), as in a chat that no discussion binds, and stays so however often the chat is shaped from its discussions meanwhile.
    - At the send it waits for the discussion's own writer (C8.6, "One writer at a time"): while a turn of the session's discussions is unsettled, nothing is typed and the message reads `Held: nothing sent`, with Send again.
  - After the hold the gateway submits the text by R2 (C8.4), with what it captured while the approved copy carries the handover (C8.9), or sends it by the direct route.
- **`POST /v1/chats/{chat_id}/messages/{message_id}/resend`** takes `{"resend_id", "hold_ms", "shown_message_id"}` (CC-20, CC-74). `resend_id` is a new UUID from the device; it becomes the new message's id, so the event id of what it sends stays unique. `shown_message_id` is as a message's (above): the newest agent message that the chat lists at the tap of Send again, `null` for none, and a body without the key is accepted.
  - The checks, in this order: the body's shape (`resend_id` a lowercase UUID v4 and `shown_message_id` in its form, 400 `malformed`; `hold_ms`, 422 `invalid_hold`); the switches and `router_drift` on the path of the route that the Send again goes by (below), `discussion` or `conductor`, the `conductor` path's for a message that the chat lacks; idempotency, by device and `resend_id` over (chat id, original `message_id`), a replay answering its 202 again; the chat, 404 `not_found`, and one held or being sent, 409 `already_answered`, and while a held Chat on an item of its session is under way, 409 `already_answered` with that Chat as the winner (C3.3); 409 `resend_unavailable` unless the original message's delivery offers `resend`, and while a Send again of it stands, one accepted whose hold was neither undone nor dropped, whatever the message's delivery then says; then the route's own checks, as a first send has them: for a Send again that goes to its discussion, 422 `needs_pane` while the approved copy lacks R2 (C8.9), and neither of the direct route's two; for one that goes by the direct route, 422 `resend_needs_pane` for a session that the catalog no longer lists, and 503 `host_unreachable`, and, where the original was a discussion's turn and the session is a steward's, the steward's grammar on the original's text (422 `use_answer_bar`, `confirm_control`), which its first acceptance, for the discussion, did not check; then 429 `device_rate`.
  - Accepted, it is held, op `resend`, and the new message, John's, is stored at once under `resend_id` with the original's text, `in_hold`, its `binding` the original's discussion where it goes to that discussion and `null` where the direct route carries it. The original's `resend` turns `false` at acceptance, and back to `true` if the hold is undone or dropped. It stays `false` meanwhile and after the send, whatever the send's outcome: a discussion turn held before its send is served so each time the gateway reads its row again, at a start included, so that one message is sent again once. The 202 body is C3.1's with `op` `resend`, `target` the chat id and `message_id` the `resend_id`.
  - Send again goes by the route that held the original (John's decision of 2026-11-14), which the original's `binding` tells (C2.2), with the one exception that a first send has too (John's decision of 2026-11-15; CC-75).
    - **A discussion's turn held before its send** (`held` with `hold` `not-sent`, C8.3) is retried in its discussion: after the hold, the gateway makes a new submit to R2 (C8.4) for the same discussion, the original's `binding`, with the original's text and the event `app:<device>:<resend_id>`, a turn key of its own, so that the director's at-most-once holds and one tap makes one turn. Nothing of it is typed by the direct route, but in the one case below. The new message's delivery is a discussion turn's (C2.2): the director takes the turn or holds it as any turn of the inbox's, so that a reply it holds again, as one whose chat still does not end with the discussion's newest question, or, handed over with nothing, one still too early or still not in the inbox (C8.4), reads `held_unsent` again, with Send again, and one it takes is delivered as any discussion turn is. The turn hands over what the chat shows at the tap of Send again, captured at the Send again's acceptance as a message's is at its own (above), and never what the original handed over, which once superseded could not be bound again (the coordinator's ruling of 2026-11-14, for John to confirm). The discussion is the original's own, whatever the chat binds by then: a submit that R2 refuses, as for a discussion no longer active, leaves the new message `refused`, `Not sent`, with nothing sent anywhere, and its text is John's to send as a new message.
    - **Such a turn whose chat ends, at the tap of Send again, with a message that the director does not hold** is judged at that acceptance as a first send is at its own (above): where what the chat shows then is captured as `not_directors`, while the approved copy carries the handover, no turn of the discussion could be bound to it, and the new message goes by the direct route instead, `binding` `null`, its row keeping the route `conductor` and the capture, under the direct route's checks (above). Every other capture leaves it a turn of its discussion. A turn held with the kind `other` by a row accepted before 2026-11-15 is sent again so too: its Send again captures anew.
    - **A message of the direct route's** goes by the direct route to the session's current conversation: after the hold, the gateway sends the text as John's new message under `resend_id`, with a fresh identity and a fresh transcript baseline. The new message's delivery is the direct route's (C2.2). So does a reply that went by the direct route in a chat that a discussion binds, whose `binding` is `null`: nothing is captured for its Send again, and the send waits for the discussion's own writer as the first did (C8.6).
- **`POST /v1/chats/{chat_id}/done`** takes `{"hold_ms", "write_id"}` (C3.1). It types nothing into the session (§7.3).
- **`POST /v1/stewards/{name}/digest`** takes `{"hold_ms", "write_id"}` (C3.1). The gateway types `digest`, and the digest lands in the steward's chat. An unknown name gets 404 `not_a_steward`. A steward has one held Digest: a call made while a hold of the op `digest` on that steward's chat is still pending passes the same checks in their order, places no second hold, spends no typed operation of the device's (§13.9) and gets 202 with that hold's own body (C3.1), its `hold_id` and its `due_at` whatever `hold_ms` the call names and `replayed` `false`, whichever device asks, though only the device that placed the hold can cancel it (C3.1); its own `digest` record names the asking device and the `write_id` that this call named, not the first's; once that hold has taken effect, or been undone or dropped, the next call places its own.
- **`POST /v1/decisions/{steward}/{decision}/undo`** takes `{"confirmed": true, "hold_ms", "write_id"}` (C3.1). The gateway types `D-<n> undo`. An unknown decision gets 404 `unknown_decision`.

### 3.5 Approvals and refresh

- **`POST /v1/router/approve`** takes `{"commit", "write_id"}`, the `head` of the review that `GET /v1/router` served and the approval's own id (C3.1), and returns `{"commit", "approved_at", "audit_seq"}`. Its records, `router-approve`, accepted or refused, name the device that signed it as `device_id`, beside `by`, and the `write_id`, so that a sync's summary serves both (C2.4); the terminal's approval names neither. Errors, in this order: 400 `malformed` for a body with no `write_id` of C3.1's form, with one that is spent (C3.1), or with no commit of C0.5's form; 503 `writes_disabled` and `breaker_tripped` while the kill switch or the breaker stands (§12.7 check 3); 422 `unknown_commit` for a commit that is not one since the approved commit; 409 `review_stale` for one since it that is not the review's head, whether or not it changes the reviewed files, as a head that a later commit superseded, since a review shows the diff to its head alone, and the app reads the review again; 422 `review_altered` while a diff of the review is `diff_altered`, which only the terminal approves; 409 `already_approved`. It is signed with `sig` from John's unlocked phone (answer 5). The app offers Approve for the review's `head` alone, while `approved` is not `null`, `head` is not `approved.commit` and no diff is `diff_altered`, even when `commits` is empty, since approving `head` is what clears the review; its question names `head`'s first seven characters, `Approve {commit}?`. While a diff is altered it shows C11.1's `review_altered` line in Approve's place and sends nothing. After every attempt, taken or refused, it reads the review again.
- **`POST /v1/builds/approve`** takes `{"commit", "write_id"}` as the router's approval does (C3.1; since 2026-11-27, before which it took `{"commit"}` alone), and has the same answer and the same errors in the same order, for the app repository (§14.3), its records, `build-approve`, accepted or refused, naming the device that signed it as `device_id`, beside `by`, and the `write_id`; the terminal's approval names neither. Before all of them, and before anything of its body is read, a device of platform `web` is 403 `roster_required`, recorded with the device and no id: the call is not open to a web device (below).
- **`POST /v1/refresh`** takes `{"profile_expires_at"}` and returns 202 `{"request_id", "requested_at"}`. The app sends it while hera's LAN address answers and 3 days or fewer remain. The gateway refuses (CC-23), in this order:
  - a body that is no object, or whose `profile_expires_at` is neither a timestamp nor null, 400 `malformed`;
  - a request while the kill switch or the breaker stands, 503 `writes_disabled` or `breaker_tripped`;
  - a request that came through the WireGuard listener, 409 `not_home`, since a refresh needs the home Wi-Fi;
  - a second request from one device within 6 hours, 429 `refresh_too_soon`;
  - a request while one runs, 409 `refresh_running`.

  The rest is C9.
- **From a web device**, on a gateway in `loopback` mode (C0.7), these calls answer as the code has them, none of it made for a browser. `GET /v1/builds` takes a web device's `sig` key as any device's, and the review is served, though no web device installs a build of the app (C9.4). `POST /v1/builds/approve` is not open to a web device: every request is 403 `roster_required`, as the roster's calls answer its `sig` key (C4.4), whatever its body, recorded as `build-approve`, refused, in the web device's name, with nothing approved and no refresh asked for (since 2026-11-27, before which it was taken as any device's). The page never makes the call (the design of 2026-11-16, 5.5 and section 8), and a browser's key, which no hardware holds, is to approve no build that hera's script would then install; a build is approved for a web gateway at hera's terminal, `agent-inbox approve-build`. `POST /v1/refresh` is never accepted: after the body's shape and the switches, every request is 409 `not_home`, on whatever network the browser stands, since in `loopback` mode no request comes through a LAN listener.

### 3.6 Devices

- **`POST /v1/devices/{device_id}/approve`** takes `{}` and returns `{"device": Device}`. A device not pending gets 409 `not_pending`.
- **`POST /v1/devices/{device_id}/revoke`** takes `{"confirmed": true}` and returns `{"device": Device}`. A device revokes only *another* one (403 `self_revoke`); the terminal revokes any. Revocation voids the device's outbox and, for the iPhone, every unused nonce (§13.8). The iPhone is the device that `gateway.toml` names (`ha_iphone`, C7.6), by its id or, where the key holds a pairing's name, as the active device of that name that was paired most recently (C7.7; CC-95): its revocation, from a device or from the terminal, voids the nonces in the transaction that revokes it and turns the notifier off (C7.7). A device's push subscription, with its queue and its cards, goes in the transaction that revokes it (C7.10): whatever device is revoked and whoever revokes it, its rows of the three push tables (C7.5) are deleted there, with one `push-unsubscribe` record whose `why` is `revoked`, written after the revocation's own; a device with no subscription leaves none, and a revocation that fails leaves the subscription as it stood. At the terminal, `agent-inbox revoke <device id>` prints `revoked <device id>`, and where the device is the one that `ha_iphone` names, stderr says what `pair`'s offer says of the same act (C6.1): `<device id> was ha_iphone in gateway.toml: Home Assistant's notifications are off until that key names an active device`. Where the key holds a pairing's name, the device was the iPhone and no active device of that name is left, the line is C11.13's other row, which says what is true then: `<device id> was the phone, which ha_iphone names as <name>: Home Assistant's notifications are off until a browser is paired under that name`; where an older active device of the name is left, that one is the iPhone from then, Home Assistant's path stays on, and nothing is said. The pseudo device `ha` is no device of the roster: nothing approves or revokes it.
- **`POST /v1/breaker/reset`** takes `{}` and returns `{"breaker": {"tripped": false, "since": null, "cause": null}}`. 409 `breaker_not_tripped`. The kill switch is never cleared from a device (§13.10).
- **`agent-inbox breaker reset`**, at the terminal, clears a tripped breaker after hera's factor, and takes no argument (CC-83). It is the reset that a web device's gateway has, since a web device has no roster key (the design of 2026-11-16, 16.3 item 1), and it stands in both listener modes, beside the call where a device has a roster key. In this order: a breaker that is not tripped is `The breaker is not tripped.` on stderr and exit 1, the factor not asked; the factor, asked with the reason `Reset the agent inbox's breaker`, and without it `hera's factor was not given: the breaker stays tripped` on stderr and exit 1; then the reset, recorded as `breaker` with `tripped` false, `by` `terminal`, `verdict` `accepted` and no signature, and `breaker reset: tripped since <since> for <cause>` on stdout, exit 0. It needs no gateway serving. Every reset of the breaker, a device's and the terminal's alike, adds one to a count of resets that the store keeps beside the breaker (`meta.breaker_resets`), in the transaction that clears the breaker and writes the reset's record, so that the three are committed together or not at all; a refused reset, `breaker_not_tripped`, moves nothing. A gateway remembers the count it last saw, from its start on. It reads the count again before it counts a typed operation or a strike toward a trip (a roster signature's failure, a digest mismatch, an intake call refused for its secret or its source) and at each read of the breaker, and where the count has moved it first forgets what it holds toward a trip: the typed operations of the minute and the hour and the three kinds of strikes, as at a device's reset. It asks nothing of what it last read the breaker as, so a gateway follows the terminal's reset though it never read the breaker tripped, and the operation or the strike that comes next after a reset is the first counted since it. The one residue: a reset made at the terminal that commits between a strike's reading of the count of resets and that strike's own count is followed by that strike's own trip, where it is the third of its kind within 600 s with the strikes held from before the reset; that fails closed, and a second reset clears it. The kill switch is not touched.
- **`POST /v1/presence`**: C2.4.

### 3.7 The fleet (§10; CC-51 to CC-55)

The gateway's fleet collector (§12.2 item 8) builds one snapshot from what it reads on hera, and nothing else: agent-deck's catalog (hera's `list --json` every 10 s, each remote's `remote sessions <name> --json --with-errors` every 60 s, `conductor status --json` every 30 s), each row kept to its named fields; the stewards' files, checked with each of hera's rounds and read again when a file's stamp moves (C8.5); the scanner's `state.json` (C8.7) when its mtime moves; the store's items; `agent-mail channels` every 60 s; and `agent-mail doctor` on hera every 5 minutes. It never runs `agent-mail pending`, `steward-signals signals` or `probe`, each of which writes (§10.5), and it does not read agent-deck's `health --json`. It builds the snapshot again at the end of each engine tick (every 5 s, with that tick's stewards and scanner state), after each `agent-mail` read, and at each `GET /v1/fleet`: a change that a read found, or a change to an item, shows in the snapshot, and its frame follows, no later than 5 s after it. Every string it serves that a session, a steward or agent-mail wrote is the sanitizer's output (C0.4); the status words' reasons (C3.8) and the doing lines (C11.9) are the gateway's own.

**`GET /v1/fleet`** returns:

| Key | Value |
|---|---|
| `fleet_rev` | int, below |
| `at` | timestamp: the gateway's clock |
| `sources` | `{"conductors", "stewards", "channels", "mail_doctor"}`, each `{"period_s", "as_of"}`: its refresh period, 30, 10, 60 and 300, and the time of its last good read, `null` before one; `channels` adds `truncated`, `true` when agent-mail cut its text at 8 KB, so that topics past the cut are missing |
| `hosts` | `[Host]`: hera first, then each remote in `remote list`'s order |
| `sessions` | `[Session]`: by host in `hosts`' order, then in the listing's order |
| `conductors` | `[Conductor]`: CC-22's (C3.2), in `conductor status`'s order, each with `steward` |
| `topics` | `[Topic]`: in `agent-mail channels`' order |

**Which source each value is as of** (§10.4):

| Value | Its source's `period_s` and `as_of` |
|---|---|
| a Session, its `status`, `reason` and `last_activity_at`, and its doing line | its host's |
| a Conductor's `session_id`, `title`, `host` and `running` | `sources.conductors` |
| a Conductor row's word and reason, which are its session's | its session's host's too, and 60 s for a host the snapshot does not list |
| a Conductor's `steward` | `sources.stewards` |
| a Topic, and the Topics section | `sources.channels` |
| a Host's `mail_paused` | `sources.mail_doctor`; grey, the header's segment says since when (C10.2) |
| a said line and `last_response` | 60 s, against the read's own `as_of` |

`open_items`, a Session's `chat_id` and `open_questions` come from the store and are never grey; a Conductor's `chat_id` is made from its `session_id` (C3.2).

**Ages and grey.** The app judges a value's age against the snapshot's own `at`, not its clock: a value is grey, and reads `as of {time}` (C11.10), when `at` is more than three of its source's `period_s` after that source's `as_of`, or that `as_of` is `null`; a said line or a last response, when the `at` of the read that served it is more than 180 s after its `as_of`, the on-screen read's `at` or the session detail's. A row's last line, doing or said, is also grey when the `at` of the on-screen read that served it is more than 90 s before the snapshot's `at`, and a last response when its detail's `at` is; both stamps are the gateway's. A grey said line reads `as of {time}` from its read's own `as_of`, under the line and before the row's own, once when the two read the same; a line greyed only by its on-screen read's age that has no `as_of`, a doing line among them, reads it from that read's `at`. A session whose host the snapshot marks unreachable, the host's `reachable` `false`, is grey from that snapshot on, however new that host's last listing is, since the snapshot itself says the listing is stale: its row reads `as of {time}` from that listing, the session's `as_of`, and its last line, doing or said, is grey with it and reads no `as of` of its own, the row's one standing for both. A Conductor row's word and reason are its session's and are grey by that session's host's `period_s` and `as_of` too (60 s when the host is not listed), and at once while that host is unreachable; the row's `as of {time}` is from the earlier of the reads that grey it. A row's age (`last_activity_at`, §10.4) is the snapshot's `at` less `last_activity_at`, plus the time the device's clock has run since it read that snapshot. A snapshot read more than 90 s ago by the device's clock while a fleet view is shown greys every value, and the Fleet's header adds `as of {time}`, `{time}` from the snapshot's `at`, after its first segment (C10.2). The app reads the snapshot every 30 s while a fleet view is shown (C2.4), so a quiet fleet neither freezes nor greys.

**Times the gateway does not keep.** Of what agent-deck, the scanner, a steward or agent-mail wrote, the gateway keeps a time only from the start of 1970 to the end of 9998, UTC, so that C0.3's timestamp can carry it; any other reads as no time. A `last_activity_at`, a `said_at`, a `last_response.at`, a Topic's `last_post_at`, a `status.last_post_at` or a `paused_since` so timed is `null`, and its row is otherwise whole. A STATUS so stamped is out of its form, so its `status` is `null`; a decision so stamped is left out of `decisions`; and a DIGEST.md with such an mtime gives `digest` `null`.

**An older gateway.** A gateway before this contract serves `{fleet_rev, at, conductors}` alone; by C0.2 its `sources`, `hosts`, `sessions` and `topics` read `null`, which differs from `[]`. While `sessions` is `null` the app shows the Fleet as slice 1's conductors list (Stewards and conductors only, with `Lines.conductor`'s line and no word), shows no header counts, no Topics and no host sections, makes no on-screen read and opens no session or steward detail, and still opens chats by `POST /v1/chats` and the pane by its own call. A Conductor without `steward` is shown with no steward fields. A 404 `not_found` (not `session_not_listed` or `not_a_steward`) from `GET /v1/sessions/{session_id}`, `GET /v1/sessions?ids=` or `GET /v1/stewards/{name}` means the same, and the app reads the snapshot again rather than showing the refusal's line. The app's tests show the Fleet against a snapshot of that form.

A **Host**:

| Field | Type | Null | Rule |
|---|---|---|---|
| `host` | string | no | `hera`, or the remote's name as `remote list` gives it |
| `reachable` | bool | no | its last listing was got; a remote that `remote list` no longer names leaves `hosts` |
| `since` | timestamp | no | when `reachable` last changed, or when the host was first tried |
| `as_of` | timestamp | yes | when its last good listing was got; `null` if never |
| `period_s` | int | no | its listing's period: 10 for hera, 60 for a remote |
| `listed` | int | no | its sessions in `sessions` |
| `archived` | int | no | its sessions that agent-deck lists `archived`, which `sessions` leaves out and the host's line counts (§10.1) |
| `mail_paused` | bool | yes | hera's only: `true` when `agent-mail doctor`'s last good read reported its pause, `false` when it printed `paused: no`; `null` before a good read, and on every other host, whose doctor the gateway does not run |

hera's row is in `hosts` from the first snapshot: until hera's first listing has returned, it reads `reachable` `false`, `as_of` `null`, `listed` and `archived` 0, and `since` the gateway's start. A `remote list` that fails has no place in the snapshot or in health (C10.1): the gateway logs it, as `catalog.remote_list_failed`, and the remotes stay as they were, each as its last listing left it, its `as_of` growing old; after a start there are none, and `hosts` is hera alone until the first `remote list` that succeeds.

A **Session**:

| Field | Type | Null | Rule |
|---|---|---|---|
| `id` | string | no | C0.5's session id |
| `host` | string | no | its host's `host` |
| `title` | string | yes | agent-deck's title, whole, a Positron session's included (C1.6) |
| `tool` | string | yes | agent-deck's `tool` as listed |
| `group` | string | yes | agent-deck's group |
| `positron` | bool | no | C1.1's rule: the Positron group or a group under it, a Positron-only host, or a session the gateway cannot place |
| `role` | string | yes | for a session of hera's listing whose row names a `conductor_name`: `director` or `steward` only for the one session that `executors.conductor.session_of_conductor` picks for a name that `conductor status` names and that is `director` or C0.5's `<steward>`, whether or not conductors are enabled; `conductor` for every other such session, a second session under the director's or a steward's name included; `null` for every other session, and for every remote session, whose row carries no `conductor_name` |
| `conductor` | string | yes | that `conductor_name` |
| `status` | string | no | its word, C3.8 |
| `reason` | object | no | `{"code", "text"}`, with no `at` (not C1.5's Reason): the word's reason, C3.8 |
| `as_of` | timestamp | yes | its host's `as_of`: every value of the row is as of that listing |
| `last_activity_at` | timestamp | yes | agent-deck's `last_activity_at`, read in any of its three forms (§10.3), as C0.3's |
| `open_items` | [string] | no | the ids of the items whose `asker.session_id` is this session and that are open: in the unread stream, or `held`, `sending` or `awaiting_confirmation`; oldest `since` first |
| `chat_id` | string | yes | `chat:<session>` when the store holds that chat, else `null`; `POST /v1/chats` opens one (C3.4). A Conductor's `chat_id` names the same chat whether or not the store holds it (C3.2) |

- A Session carries no said line, no doing text and no last response, for any session: the on-screen read and the session detail serve them (below). So no value of the snapshot moves with a session's every turn, and the snapshot holds no Positron session's words but its title (C1.6).
- Archived sessions are left out and counted in their host's `archived`. A host whose listing fails keeps its last good listing: its sessions stay as that listing left them, each `unreachable` (C3.8), its row's `as_of` that listing's (§10.4).
- A remote's row carries no `background_work` and no `conductor_name` (agent-deck's `internal/session/ssh.go`), so a remote session's `role` and `conductor` are `null`, and its Working or Idle rests on its `substate_detail` (C3.8).
- A conductor that is neither the director nor a steward is no Conductor: it is a Session with `role` `conductor`, and a chat with it goes by the direct route as any session's does (C3.4, C8.6). The director's and the stewards' sessions are Sessions too, with their `role`; the app shows a Session under Stewards and conductors, and not again under its host, only when a Conductor's `session_id` names it; a Session with `role` `director` or `steward` that no Conductor's `session_id` names (while conductors are not enabled, for one) shows under its host with its role mark. A Conductor with `session_id` `null` shows its name, `+{topic}` for a steward, and `not running`, with no word.
- **The app's sections** (§10.1). **Needs you** lists every Session whose `status` is `needs_you`, a steward's and the director's included, oldest `last_activity_at` first, and `{n}` in `Needs you {n}` counts those sessions. A session listed there is not listed again under its host; a steward's or the director's session listed there keeps its Conductor's row in Stewards and conductors too. **Stewards and conductors** lists the Conductors in their order. **Topics** lists the topics. **Sessions · {host}** lists, in `hosts`' order, each host's other sessions (those neither in Needs you nor named by a Conductor's `session_id`), in the snapshot's order, those with `status` `stopped` in its collapsed `Stopped {n} ›`.
- **Values this build does not know.** The app decodes the snapshot row by row: a Session, Host, Conductor or Topic it cannot read is left out and the rest shows. A `status` outside C3.8's nine shows no word, only its `reason.text` as it stands, sorts after `idle` and before `stopped`, and counts in no section but its host's. An unknown `role` reads as `null`; an unknown `doorbell` shows nothing; an unknown `by` reads `other`; a `last_response.format` other than `markdown` is shown as plain text. `reason.code` is never shown, so an unknown code changes nothing. A session whose host has no Host row the app can read is drawn in a section of its own after the hosts', headed `Sessions · {host}` from the session's own `host`, and judged by a remote's period, 60 s. A `digest` out of its form reads as no digest; the steward's members and decisions show.

A **Conductor** is CC-22's (C3.2). Its `session_id` and `chat_id` are `null`, and its `running` `false`, also when the session that `executors.conductor.session_of_conductor` picks for it is one that agent-deck lists `archived`: the snapshot leaves that session out, so no Conductor names it.

A Conductor's **`steward`** is `null` for the director, and for a steward:

| Field | Type | Null | Rule |
|---|---|---|---|
| `status` | object | yes | STATUS's line (C8.5): `{"at", "tick", "open", "active", "waiting_john", "last_post_at", "doorbell"}`, `at` its stamp, `tick` its cadence in minutes, `last_post_at` `null` when the line gives no stamp, `doorbell` `ok` when STATUS writes `ok`, `missing` for any other value; `null` when STATUS is missing or out of its form |
| `stale` | bool | no | `status.at` is more than two ticks before the snapshot's `at` (§10.2); `false` while `status` is `null` |
| `paused_since` | timestamp | yes | steward-state.json's `paused` (S4, C8.5); `null` while the key is absent |
| `open_questions` | [string] | no | the ids of its `stq:` items that are open, as a Session's `open_items` are |
| `purpose` | string | yes | the text under TOPIC.md's `## Purpose`, up to the next heading, its blank lines at either end removed, cut at 500 characters with `…`; `null` when TOPIC.md has none |

A **Topic**, one for each channel line of `agent-mail channels`:

| Field | Type | Null | Rule |
|---|---|---|---|
| `channel` | string | no | C0.5's `<channel>` |
| `purpose` | string | no | as agent-mail prints it |
| `posts_7d` | int | no | its posts in the last 7 days |
| `last_post_at` | timestamp | yes | its newest post's stamp; `null` for `none` |
| `subscribers` | [string] | no | the names `subscribers listed:` gives, in its order; `[]` for `none`. agent-mail lists them from the peers' member records, so they are approximate |
| `steward` | string | yes | the steward whose TOPIC.md heading names this channel while its topic is open, else `null` |

A Topic's `steward` is one of the snapshot's Conductors: of the stewards that `conductor status` names whose TOPIC.md names the channel while its topic is open, the first by name. A steward's directory that `conductor status` names no more gives no Topic its `steward`, though its TOPIC.md still names the channel.

**What the gateway runs of agent-mail** (§10.5). The CLI's path is the configuration's `agent_mail`. It runs exactly two command lines, with no name and nothing more, and refuses to build any other: `<agent_mail> channels` and `<agent_mail> doctor`, each with a 15 s timeout.
- **`channels`**, every 60 s. Its text is agent-mail's `channels_text` with no name: a first line `agent-mail: <n> channel(s)`; one line per channel, `+<channel>[ (<marks>)][ (pinned)]: <purpose>; <n> post(s) in 7 days; last post <stamp or none>; subscribers listed: <names, comma and space between, or none>`; the `known sessions` line; and, where the text passed 8 KB, the marker `[... the rest is cut at 8 KB]`, which sets `truncated`, in place of the lines it cut; then, after the cut marker where there is one, the line `bound name none; host <host>; watch backend <backend>; mailbox on NFS: <yes (<kind>), no (<kind>) or not checked>`, which agent-mail always prints last. Lines after the first that do not begin with `+` are passed over. Each channel line is read from its right end, so that a purpose holding `; ` survives: the subscribers after the last `; subscribers listed: `, the stamp after the last `; last post ` before it, the count before ` post(s) in 7 days`, and the purpose between the first `: ` after the channel and its marks and that count. A stamp is agent-mail's `YYYYMMDDTHHMMSSZ`, with or without six digits of fraction. A run that exits other than 0 or times out, or text whose first line is out of that form, or any line that begins with `+` and is out of it, or a count of channel lines other than the first line's when no cut marker is present, is a failed read: the topics stay as the last good read left them, and C10.1's `sources.channels` says so. It never serves no topics in place of a failed read.
- **`doctor`**, on hera every 5 minutes. It exits 1 whenever it reports a finding, so exits 0 and 1 are both read. A line `paused: no` sets hera's `mail_paused` `false`; a line that begins `finding: paused: ` sets it `true`. A run that exits otherwise or times out, or prints neither, is a failed read: the mark stays as the last good read left it, and `sources.mail_doctor` says so.

**`fleet_rev`** (CC-51) counts from 1 at the gateway's start, in memory, and grows by one whenever the snapshot's content changes: any value except `fleet_rev`, `at`, the `as_of` of a source, a host or a session, and a session's `last_activity_at`. So a session's activity, a background job's elapsed time and a listing that finds nothing new move nothing; a word, a reason, a title, an item opened or closed, a STATUS rewritten, a post on a topic and a host's reach do. The passing of time moves it only where a value turns on it: a steward's `stale` turning true at the first build after its second tick lapses, and a limit's reset time passing. The app ages times itself (§10.4). The `fleet` frame (C2.4) follows each move.

**`GET /v1/sessions?ids=<id>,<id>`**, the on-screen read (CC-53), at most 50 ids, returns:

```json
{"sessions": [{"id": "7f6e5d4c-1794002400", "said": "Pushed a59751f: the ledger check now reads both archive formats.",
               "said_at": "2026-11-12T21:39:12.000Z", "doing": "workflow ledger-check 3/5 · 6m12s",
               "as_of": "2026-11-12T22:19:40.000Z"}],
 "at": "2026-11-12T22:20:05.000Z"}
```

- `said` is the first line holding more than white space of the session's last response, read by `agent-deck session output --json [--if-version <v>] <id>`, or for a remote's session `agent-deck remote <name> session output --json [--if-version <v>] <id>`, with its escape sequences removed, sanitized, and cut at 200 characters with `…`; `null` when the session has no last response. `said_at` is that response's `timestamp` read by `catalog.parse_time` and served as C0.3's; `null` when it is missing, empty or names no zone. `as_of` is when the read that `said` comes from was made, `null` when none has been.
- `doing` is the session's doing line (C11.9) when it names work of the session's own, and `null` when the only work behind it is a background shell, a monitor or a watcher, which the row's reason says while the session is at its prompt; the session's detail serves the line either way. The line is made from the session's row as of its host's listing, and is `null` too when the session does nothing that line names. The example's session is the one the snapshot's example lists on andoria-08: a remote's row carries no `background_work`, so its doing line is its `substate_detail` as it stands, where hera's row of the same work, which carries one, reads `workflow: ledger-check · 3/5 · 6m12s`. A row shows `doing: {doing}` while `doing` is not `null`, else `said {time} "{said}"` while `said` is not `null`, `{time}` from `said_at`, and `said "{said}"` when `said_at` is `null`; else no line. So the row of a session that keeps only a shell, a monitor or a watcher shows what it said.
- The request is the only signal of which rows are on screen (§10.7): the gateway reads a session's last response for this call alone, and nothing is recorded of who asked. The app asks for the sessions whose rows it shows when that set changes, or when a snapshot it reads changes one of those rows, at most once every 2 s, and again 30 s after its last ask while rows stay on screen; an ask that got no answer, a 5xx or a 429 that names no wait is made again 10 s later; with more than 50 rows on screen it asks for the first 50 in screen order. A session is on screen while any of its rows is; a Fleet whose window is covered, in the background or idle has no row on screen. The response lists the sessions in the request's order, each once.
- **Its pace.** For this call, each session's `session output` runs at most once in 60 s, for all devices together; between, the session is served from the gateway's cache. Each call after the first sends `--if-version` with the `content_version` last read, and an `unchanged` answer keeps the cached line with the new `as_of`. An `unchanged` answer that names another version than the one sent, or none, drops the cached entry, so that the session's next read is whole. A `content_version` out of agent-deck's form, one word of at most 128 letters, digits and `._:+/=-` that begins with a letter or a digit, is not kept, and the session's next read is whole. At most 4 calls to remote hosts and 8 to hera run at once, in all; a read that would pass either cap waits its turn behind it, in the order asked. The call waits at most 5 s for the reads of the sessions it names, whichever call started them, then answers with what the cache holds: a session whose read still waits its turn, or still runs, is served from the cache this time, and its read finishes into the cache. A session whose host is unreachable is not read, and is served from the cache. A read that fails leaves the cache as it was, and a failed read of a hera session sets `sources.session_output` (C10.1). For `GET /v1/sessions?ids=` and `GET /v1/sessions/{session_id}` the app's first attempt on the LAN waits 8 s, not 3 s, since the gateway may hold them 5 s.
- An id that is no listed session, an archived one included, is left out. No `ids`, more than 50, or an id out of C0.5's form is 400 `malformed`. Beyond the device's budget (C3.2) it is 429 `rate_limited`.
- It serves a Positron session's said line and doing text whole: it is one of C1.6's six calls.

**`GET /v1/sessions/{session_id}`**, a session's detail (CC-54), returns `{"session", "said", "said_at", "doing", "last_response", "as_of", "at"}`, as the examples below show whole, `at` the gateway's clock.

- `session` is the Session as the snapshot serves it, word, reason, `open_items` and `chat_id` included. The app draws a session's word, reason and age from the snapshot's row while the snapshot lists the session, and from the detail's own `session` only for one it no longer lists. `said`, `said_at` and `as_of` are the on-screen read's; `doing` is the session's doing line (C11.9) whatever work it names, a background shell's, a monitor's or a watcher's included, and `null` when the session does nothing that line names.
- `last_response` is the session's last response whole: `text` with its escape sequences removed and sanitized, cut at the last line end within 64 KiB of UTF-8, or, with no line end within it, at the last whole character within it, `truncated` then `true`; `format` `markdown`; `at` its `timestamp`, read as `said_at` is, `null` when agent-deck gives no `timestamp` or one that is empty or names no zone. It is `null` when the session has none. With `last_response` and `as_of` both `null` hera has not read the session, and the app shows no `No last response`; it reads the detail again 5 s after that reply, at most three times while the detail stays shown and only while the session's row is not `unreachable`, then at its 30 s. Such a reply never replaces a last response the app already holds.
- The gateway reads `session output --json --if-version` for it when its cached read is older than 10 s, under the on-screen read's caps and its 5 s wait; a session whose host is unreachable is not read, and the detail serves the cache and the last listing, its word `unreachable`. The app reads the detail again every 30 s while it is shown, and on a `fleet` frame whose snapshot changes the session's row. A detail's read refused 429 with `retry_after_s` is made again when that wait ends; with no wait named, at its 30 s.
- Chat and Pane need nothing more: a Chat calls `POST /v1/chats` with `{"session": <id>, "write_id"}` (C3.4), which answers `created: false` for a chat that exists, so that hera holds the chat the app opens; `chat_id` is information; the Pane reads `GET /v1/sessions/{session_id}/pane`, and its attach command is built from `session.host` and `session.id` (§6.9).
- A session the catalog does not list, an archived one included, is 404 `session_not_listed`; an id out of C0.5's form, 400 `malformed`. It spends the device's detail budget (C3.2).
- It serves a Positron session's text whole: it is one of C1.6's six calls.

**`GET /v1/stewards/{name}`**, a steward's detail (CC-55), and `GET /v1/stewards/{name}?digest=1`, return:

```json
{"conductor": {…},
 "members": [{"name": "nix-1", "host": "hera", "harness": "claude"}],
 "decisions": [{"decision": "D-7", "at": "2026-11-12T21:40:00.000Z", "q_id": "nix-4", "letter": "A", "option": "pin",
                "by": "john", "who": "John, in my session (pane, Discord or app, not distinguishable)"}],
 "digest": null}
```

- `conductor` is the steward's Conductor as the snapshot serves it, its `steward` fields included.
- `members` are the rows of TOPIC.md's `## Members` table, `| name | host | harness |`, each cell as written; `[]` when the table is missing.
- `decisions` are the last five of the lines the reader keeps (those stamped at or after steward-state.json's `topic_since`), in the file's order, the last first, as C8.5 reads them: `decision` its `D-n`, `at` its stamp, `q_id` and `letter` `null` for `-`, `option` its option text, `by` `john`, `default`, `worker` or `other` by the `by:` field's form (C8.5), and `who` that field as written.
- `digest` is `null` unless the query is `digest=1`; then it is `{"text", "at", "truncated"}`: DIGEST.md's text, cut at the last line end within 32 KiB of UTF-8, or, with no line end within it, at the last whole character within it, `truncated` then `true`, and `at` its mtime; `null` when the file is missing or cannot be read. It is read only then.
- A name that is no steward `conductor status` names is 404 `not_a_steward`, as for the digest call (C3.4); any other query is 400 `malformed`. It spends the device's detail budget (C3.2). `?digest=1` is counted against the details' budget. Refused 429, the app keeps the ask standing and makes it again once when `retry_after_s` ends, 30 s on when none is named; a second 429 and any other failure show hera's reason, or the offline line, in the Digest section.

**Examples.** A snapshot at 14:20 in hera's zone: on hera, a session that waits on John, a Positron session at work, the director's and a steward's sessions; on andoria-08, a session whose background workflow its `substate_detail` names; clio unreachable since 12:14, its session as of its last listing; the director and one steward; a stewarded topic and one with no steward. A real snapshot lists every session of every host; `listed` counts those shown here.

```json
{
  "fleet_rev": 12, "at": "2026-11-12T22:20:05.000Z",
  "sources": {"conductors": {"period_s": 30, "as_of": "2026-11-12T22:19:50.000Z"},
              "stewards": {"period_s": 10, "as_of": "2026-11-12T22:20:01.000Z"},
              "channels": {"period_s": 60, "as_of": "2026-11-12T22:19:31.000Z", "truncated": false},
              "mail_doctor": {"period_s": 300, "as_of": "2026-11-12T22:17:00.000Z"}},
  "hosts": [
    {"host": "hera", "reachable": true, "since": "2026-11-12T16:00:01.000Z", "as_of": "2026-11-12T22:20:01.000Z",
     "period_s": 10, "listed": 4, "archived": 2, "mail_paused": false},
    {"host": "andoria-08", "reachable": true, "since": "2026-11-12T16:00:03.000Z", "as_of": "2026-11-12T22:19:12.000Z",
     "period_s": 60, "listed": 1, "archived": 0, "mail_paused": null},
    {"host": "clio", "reachable": false, "since": "2026-11-12T20:14:00.000Z", "as_of": "2026-11-12T20:13:02.000Z",
     "period_s": 60, "listed": 1, "archived": 0, "mail_paused": null}
  ],
  "sessions": [
    {"id": "0a1b2c3d-1794000000", "host": "hera", "title": "ares-pipeline", "tool": "claude", "group": "my-sessions",
     "positron": false, "role": null, "conductor": null,
     "status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"},
     "as_of": "2026-11-12T22:20:01.000Z", "last_activity_at": "2026-11-12T22:08:10.000Z",
     "open_items": ["qna:2b3b5c56de32"], "chat_id": null},
    {"id": "9b8a7c6d-1794005000", "host": "hera", "title": "positron-eval-harness", "tool": "claude", "group": "Positron",
     "positron": true, "role": null, "conductor": null,
     "status": "working", "reason": {"code": "turn_running", "text": "turn running"},
     "as_of": "2026-11-12T22:20:01.000Z", "last_activity_at": "2026-11-12T22:19:58.000Z",
     "open_items": [], "chat_id": null},
    {"id": "3c4d5e6f-1794001200", "host": "hera", "title": "conductor-director", "tool": "codex", "group": "conductor",
     "positron": false, "role": "director", "conductor": "director",
     "status": "idle", "reason": {"code": "at_prompt", "text": "at its prompt"},
     "as_of": "2026-11-12T22:20:01.000Z", "last_activity_at": "2026-11-12T22:19:24.000Z",
     "open_items": [], "chat_id": "chat:3c4d5e6f-1794001200"},
    {"id": "5e6f7a8b-1794003600", "host": "hera", "title": "conductor-nix-steward", "tool": "claude", "group": "conductor",
     "positron": false, "role": "steward", "conductor": "nix-steward",
     "status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"},
     "as_of": "2026-11-12T22:20:01.000Z", "last_activity_at": "2026-11-12T22:11:02.000Z",
     "open_items": ["stq:nix-steward:nix-4"], "chat_id": "chat:5e6f7a8b-1794003600"},
    {"id": "7f6e5d4c-1794002400", "host": "andoria-08", "title": "ledger-semantics", "tool": "claude", "group": "my-sessions",
     "positron": false, "role": null, "conductor": null,
     "status": "working", "reason": {"code": "background_workflow", "text": "background workflow running"},
     "as_of": "2026-11-12T22:19:12.000Z", "last_activity_at": "2026-11-12T22:19:01.000Z",
     "open_items": [], "chat_id": null},
    {"id": "1a2b3c4d-1794000600", "host": "clio", "title": "pi-translate", "tool": "pi", "group": "my-sessions",
     "positron": false, "role": null, "conductor": null,
     "status": "unreachable", "reason": {"code": "host_unreachable", "text": "clio unreachable since 12:14"},
     "as_of": "2026-11-12T20:13:02.000Z", "last_activity_at": "2026-11-12T20:05:40.000Z",
     "open_items": [], "chat_id": null}
  ],
  "conductors": [
    {"name": "director", "role": "director", "session_id": "3c4d5e6f-1794001200", "title": "conductor-director",
     "host": "hera", "topic": null, "text_version": null, "text_ok": null, "answers_enabled": false, "running": true,
     "chat_id": "chat:3c4d5e6f-1794001200", "steward": null},
    {"name": "nix-steward", "role": "steward", "session_id": "5e6f7a8b-1794003600", "title": "nix-steward",
     "host": "hera", "topic": "nix-config", "text_version": 1, "text_ok": true, "answers_enabled": true, "running": true,
     "chat_id": "chat:5e6f7a8b-1794003600",
     "steward": {"status": {"at": "2026-11-12T22:11:00.000Z", "tick": 15, "open": 6, "active": 2, "waiting_john": 1,
                            "last_post_at": "2026-11-12T22:00:12.000Z", "doorbell": "ok"},
                 "stale": false, "paused_since": null, "open_questions": ["stq:nix-steward:nix-4"],
                 "purpose": "Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, 20261102T180000Z)"}}
  ],
  "topics": [
    {"channel": "fleet", "purpose": "Fleet-wide notices; every host reads them", "posts_7d": 3,
     "last_post_at": "2026-11-11T17:02:44.000Z", "subscribers": [], "steward": null},
    {"channel": "nix-config", "purpose": "nix-config changes, pins and host rollouts", "posts_7d": 12,
     "last_post_at": "2026-11-12T18:48:03.000Z", "subscribers": ["ares-1", "nix-1", "nix-steward"], "steward": "nix-steward"}
  ]
}
```

The detail of the session that waits on John, as `GET /v1/sessions/0a1b2c3d-1794000000` returns it a moment later; its open item is C1.7's first example.

```json
{
  "session": {"id": "0a1b2c3d-1794000000", "host": "hera", "title": "ares-pipeline", "tool": "claude", "group": "my-sessions",
              "positron": false, "role": null, "conductor": null,
              "status": "needs_you", "reason": {"code": "waiting_on_you", "text": "1 waiting on you"},
              "as_of": "2026-11-12T22:20:11.000Z", "last_activity_at": "2026-11-12T22:08:10.000Z",
              "open_items": ["qna:2b3b5c56de32"], "chat_id": null},
  "said": "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index.",
  "said_at": "2026-11-12T22:08:09.000Z",
  "doing": null,
  "last_response": {"text": "I compared the two migration files. File (1) only renames columns; file (2) also rewrites the archive index.\n\n| File | Change | Lock |\n|---|---|---|\n| (1) | renames columns | short |\n| (2) | rewrites the index | about 4 min |\n\nWrite the migration for file (2) only, or both?",
                    "format": "markdown", "at": "2026-11-12T22:08:09.000Z", "truncated": false},
  "as_of": "2026-11-12T22:20:12.000Z",
  "at": "2026-11-12T22:20:12.000Z"
}
```

### 3.8 The status word (§10.2; CC-56)

The gateway derives each session's word and its reason; the app maps `status` to its word and shows `reason.text` as it stands (C11.0). The first row of the table whose condition holds decides, in the table's order, which is the words' precedence: `unreachable`, `needs_you`, `error`, `limited`, `paused`, `stale`, `working`, `idle`, `stopped`. Unreachable comes first because every other value of its row is then as of the host's last listing. The terms the conditions use:
- **Asked items**: the session's items in the unread stream whose kind is `poll`, `yesno` or `chat`. A notice never makes a session Needs you: a stall notice makes it Stale.
- **A steward's session** is the Session whose `role` is `steward` (C3.7); **its Conductor** is the Conductor whose `name` is the Session's `conductor`.
- **Halted**: status `stopped`, or `queued` (agent-deck's launch held for its group's `max_concurrent` cap, `internal/session/instance.go`).
- **The background kind**, R2's `background_kind` (`director/direct_threads.py` at 38a1822, C8.4's readiness rule), one rule for the dashboard and for a chat's readiness: the row's `background_work.kind` when it carries one, and `unknown` for a kind other than `workflow`, `agent`, `bash`, `monitor` and `watcher`; else `watching` for substate `watching`; else, for substate `background-work`, the kind its `substate_detail` begins with, as a whole word (`workflow`, `agent`, `bash`, `monitor`, `watcher`; `<n> shell` or `<n> shells` reads `bash`, and `<n> watching` reads `watching`), else `shell` when the detail holds one of the whole words `sleep`, `watch`, `sh -c`, `bash -c`, `tail` or `shell`, else `tool`; and none when there is no such detail. A remote's row, which has no `background_work`, is read by its `substate_detail` alone.
- **Busy**: substate `running`; or a background kind of `workflow`, `agent`, `unknown` or `tool`; or no background kind and status `running`. A halted session is never busy. **Idle work** is a background kind of `bash`, `shell`, `monitor`, `watcher` or `watching`: a doorbell, a tick or a test run in the background leaves the session at its prompt, and its reason says what runs.
- **The session's location** is the `where` that the last pass's `session_ids` maps to the session's id, else `local/<title>` on hera or `<remote>/<title>`.
- **A menu whose card has just closed.** A host's listing is as old as its period, so for some seconds after a card closes the listing still shows the menu that the card was. The `menu_open` row is therefore passed over for a session one of whose cards, its `qna:` items, closed at or after its row's `as_of`, the two times as C0.3 carries them: closed into one of C1.4's closed states, by an answer from any route or in its pane, by the time of its `reason`. The row then reads by the rows below, as they stand, until its host is listed again; a menu that the next listing still shows is another, and reads `menu_open`. A card marked read is not closed, since its menu stands in the pane.

| Order | `status` | Word | When | `reason.code` | `reason.text` |
|---|---|---|---|---|---|
| 1 | `unreachable` | Unreachable | its host's last listing failed (`reachable` false); `{time}` is the host's `since` | `host_unreachable` | `{host} unreachable since {time}` |
| 2 | `needs_you` | Needs you | it has asked items, or it is a steward's session, not halted, whose STATUS has `waiting-john` above 0; `{n}` is the number of its asked items, for a steward's session that is not halted the greater of that and `waiting-john` | `waiting_on_you` | `{n} waiting on you` |
| 2 | `needs_you` | Needs you | substate `interactive-menu`, with none of its `open_items` of kind `poll`, `yesno` or `chat` (so that a menu answered and in flight, `held`, `sending` or `awaiting_confirmation`, falls through to the rows below), and with no card of its own closed since its host's last listing (a menu whose card has just closed, above) | `menu_open` | `menu open, not yet in the inbox` |
| 3 | `error` | Error | not halted, substate `auth-401` | `auth_failed` | `authentication failed` |
| 3 | `error` | Error | not halted, substate `account-blocked` | `account_blocked` | `account blocked` |
| 3 | `error` | Error | not halted, substate `model-unavailable` | `model_unavailable` | `model unavailable` |
| 3 | `error` | Error | not halted, substate `process-exited`; `{n}` its `exit_code`, the second line when the row gives none | `process_exited` | `process exited with code {n}`; `process exited` |
| 3 | `error` | Error | not halted, substate `unknown-exit` | `exited_unknown` | `exited for an unknown reason` |
| 3 | `error` | Error | status `error`, its substate none of these rows' nor `usage-limit` or `model-limit` | `error` | `agent-deck reports an error` |
| 3 | `error` | Error | a status that is missing, or other than `running`, `waiting`, `idle`, `starting`, `queued`, `stopped` and `error` | `status_unknown` | `agent-deck status not known` |
| 4 | `limited` | Limited | not halted, substate `usage-limit`; `{time}` the earliest `scheduled_for` at or after the snapshot's `at` among the `session_limit_continue_jobs` entries of state.json whose `where` is the session's location (keyed `<where>\|<slot>`; the scanner keeps past entries, which are ignored), read as an ISO 8601 time with its offset (`catalog.parse_time`); the second line when there is none | `usage_limit` | `usage limit, resets {time}`; `usage limit` |
| 4 | `limited` | Limited | not halted, substate `model-limit`; `{time}` as for `usage_limit` | `model_limit` | `model limit, resets {time}`; `model limit` |
| 5 | `paused` | Paused | not halted, a steward's session whose Conductor's `steward.paused_since` is not `null` (S4); `{HH:MM}` from that stamp | `paused` | `paused since {HH:MM}Z` |
| 6 | `stale` | Stale | not halted, a steward's session whose Conductor's `steward.stale` is `true` (C3.7); `{HH:MM}` from STATUS's stamp | `status_old` | `no STATUS since {HH:MM}Z` |
| 6 | `stale` | Stale | not halted, a `page:` item whose `native.kind` is `stall` in the session's `open_items`; `{time}` the `last_change_epoch` of state.json's `progress_watch` for its location, the second line when there is none | `no_progress` | `no pane progress since {time}`; `no pane progress for 30 min` |
| 7 | `working` | Working | status `starting` | `starting` | `starting` |
| 7 | `working` | Working | busy by substate `running`, or busy with no background kind (status `running`, as at hook-lag's first sample) | `turn_running` | `turn running` |
| 7 | `working` | Working | busy, background kind `workflow` | `background_workflow` | `background workflow running` |
| 7 | `working` | Working | busy, background kind `agent` | `background_agent` | `background agent running` |
| 7 | `working` | Working | busy, background kind `unknown` or `tool` | `background_work` | `background work running` |
| 8 | `idle` | Idle | status `waiting`, `idle` or `running`, not busy, background kind `bash` or `shell` | `at_prompt_shell` | `at its prompt; a background shell runs` |
| 8 | `idle` | Idle | status `waiting`, `idle` or `running`, not busy, background kind `monitor` | `at_prompt_monitor` | `at its prompt; a monitor runs` |
| 8 | `idle` | Idle | status `waiting`, `idle` or `running`, not busy, background kind `watcher` or `watching` | `at_prompt_watcher` | `at its prompt; a watcher is armed` |
| 8 | `idle` | Idle | status `waiting` or `idle`, with no background kind | `at_prompt` | `at its prompt` |
| 9 | `stopped` | Stopped | status `queued` | `queued` | `queued; starts when its group has room` |
| 9 | `stopped` | Stopped | status `stopped` | `stopped` | `stopped` |

- Every `reason.text` is fixed text with C11.0's placeholders, and quotes no session's words, a Positron session's included: `{host}` a host, `{n}` a number, `{time}` hera's local `HH:MM`, and `{HH:MM}` a steward's UTC time.
- Paused needs S4 in the steward's own text (C8.5). Until it lands no steward writes `paused`, and a paused steward reads Idle or Stale.
- A session's word moves only with its row, its items, its steward's files, state.json and a limit's reset time passing, so `reason.text` changes only with them, and `fleet_rev` follows.

## 4. Request signatures (§13.4, §12.7 checks 1 and 2; CC-25)

### 4.1 Headers

Every app request carries exactly these three headers, in exactly these forms:

```
Content-Digest: sha-256=:<base64 of SHA-256 of the body bytes>:
Signature-Input: inbox=("@method" "@path" "@query" "content-digest");created=<unix seconds>;keyid="<key id>";nonce="<nonce>"
Signature: inbox=:<base64 of the 64-byte signature>:
```

- **The label** is `inbox`, and each header holds that one member.
- **The covered components** are fixed, in this order: `@method`, `@path`, `@query`, `content-digest`.
- **CC-25.** `@query` is covered beside `@path`, so that `after=`, `ids=` and `q=` are signed too; the design's "the path" is read as the request target.
- **The parameters** are fixed, in this order: `created`, `keyid`, `nonce`. No `alg` and no `expires`.
- **The algorithm** is `ecdsa-p256-sha256` (RFC 9421 §3.3.4): ECDSA on P-256 over the SHA-256 of the signature base, encoded as `r ‖ s`, each 32 bytes big-endian. That is raw, not DER: CryptoKit's `ECDSASignature.rawRepresentation`; in Python, convert from DER with `decode_dss_signature`.
- **Base64** in `Content-Digest` and `Signature` is standard base64 with padding (RFC 8941 byte sequences). The nonce and key bytes in ids are base64url without padding.
- **A request with no body** (every GET, every DELETE) carries the digest of zero bytes: `sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:`.
- **The gateway matches the headers strictly**, so that neither side needs a general structured-field parser:

  ```
  ^inbox=\("@method" "@path" "@query" "content-digest"\);created=([0-9]{10});keyid="([A-Za-z0-9._:-]{1,120})";nonce="([A-Za-z0-9_-]{22})"$
  ^inbox=:([A-Za-z0-9+/]{86}==):$
  ^sha-256=:([A-Za-z0-9+/]{43}=):$
  ```

### 4.2 The signature base

These lines, joined by LF, with no LF after the last:

```
"@method": <METHOD>
"@path": <the raw path, percent-encoding as sent>
"@query": <"?" plus the raw query as sent, or "?" alone when there is none>
"content-digest": <the Content-Digest header's value>
"@signature-params": <the Signature-Input value after "inbox=", byte for byte>
```

- The gateway builds the base from the raw request target (`request.rel_url.raw_path` and `raw_query_string` in aiohttp), never from decoded values.
- The app builds its URL with `URLComponents.percentEncodedPath` and `percentEncodedQuery` set from exactly the strings it signed.
- Query values percent-encode every byte outside `A–Z a–z 0–9 - . _ ~ : ,`, a space as `%20`, never `+`.
- Vector S1 in C12 is a whole request, from body to signature, that both sides must reproduce, except the signature itself, which is randomized; both must verify the one given.

### 4.3 Verification (§12.7 checks 0 to 2)

The gateway, in this order: caps and per-address rate; header grammar (C4.1); `created` within ±60 s of its clock; the key id names a key of an enrolled device in a state that allows the call; recompute `Content-Digest` over the raw body bytes and compare; verify the signature over the base; check `(keyid, nonce)` against the nonce cache and insert it; only then parse the body.

- The nonce cache keeps entries 10 minutes and takes them only after verification, so unsigned junk cannot fill it.
- The device makes a new 128-bit nonce for every transmission, retries included.

### 4.4 The keys (§13.3; CC-26)

| Key | Made | Access | Signs |
|---|---|---|---|
| `sig` | at first launch, and afresh at each new pairing (CC-31); in the Secure Enclave, P-256. The key's persisted blob is kept as a generic-password item: on an iPhone and an iPad in the default keychain access group, so it survives each reinstall; on a Mac in the login keychain under its build's service (C4.6), which has no access group | the key's own access control, which the Secure Enclave enforces on every platform: `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`, no biometric condition. On a Mac the item holding the blob, in the login keychain, is locked with the login session, and the item's own accessibility attribute is not honoured there | every request except the three below |
| `roster` | the same, its blob's item beside `sig`'s; also afresh at a rekey (C6.4) | `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`, as `sig`'s, with `.biometryCurrentSet` (Face ID, or Touch ID on a Mac that has it); on a Mac without Touch ID, Apple Watch approval (`.companion`) where the Mac offers it, else the login password (`.userPresence`); evaluated afresh each time (no reuse window). A change of the Mac's companions invalidates no `.companion` key, so once they differ from those saved at pairing the app signs no roster act with it until a re-pairing. A Mac with Touch ID enrolled never takes a weaker guard because Touch ID cannot be used at that moment: a key it cannot make then stops the pairing; and a rekey under a weaker guard than the one it replaces says so before John confirms it. The pairing body's `roster_guard` names which (C6.2) | `POST /v1/devices/{id}/approve`, `POST /v1/devices/{id}/revoke`, `POST /v1/breaker/reset` |

- **CC-26.** Each call accepts exactly one key type. A roster call signed with `sig` gets 403 `roster_required`; any other call signed with `roster` gets 403 `sig_required`.
- `POST /v1/pair` is signed with the new `sig` key under the key id `pair:<sig key>`: the 65-byte uncompressed point, base64url without padding, 87 characters. The gateway can verify it before parsing the body, then requires the body's `sig_key` to equal it. A rekey (C6.4) is signed `<device>.sig`.
- A pending device may sign only `GET /v1/sync`, which answers 403 `device_pending` until it is active (C6.3). A revoked device gets 403 `device_revoked` on everything.
- **A web device** (C6.2; CC-79; the design of 2026-11-16, 5.1) has the `sig` key alone: a P-256 key that the browser makes by WebCrypto, non-extractable, and keeps, which signs every request the page makes. It has no `roster` key. The three roster calls are not open to it: each answers its `sig` key 403 `roster_required`, and its `<device>.roster` key id, which names no key, 401 `unknown_key`.

### 4.5 The audit chain the device verifies (§12.9; CC-28)

- `hash_0` is 32 zero bytes. Each record's `hash_n = SHA-256(hash_(n−1) ‖ body_sha256_n)`, over the raw 32-byte values, written as lowercase hex.
- `body_sha256` is the SHA-256 of the record body's canonical JSON (C5.2). The body itself stays on hera.
- Vector A1 in C12 is two links.

### 4.6 Development and production (§13.3, §18; CC-32)

| | Development gateway | Production gateway |
|---|---|---|
| Pairing factor | none | hera's factor (Touch ID or Watch approval through LocalAuthentication, or a YubiKey touch), or none where `gateway.toml` says `factor = "none"` (John's J80 and J81, 2026-11-29: no Watch, and only his machines reach hera) |
| `key_storage: "software"` in the pairing body | accepted | 403 `software_key_refused` |
| `platform: "simulator"` | accepted | 403 `simulator_refused` |
| `platform: "macos"` | accepted | accepted |
| `platform: "web"` (C6.2; CC-79) | accepted by a gateway in `loopback` mode alone (C0.7); 400 `malformed` in `addresses` mode | the same |
| `platform` `ios`, `ipados`, `macos` or `simulator` | taken by a gateway in `addresses` mode alone, as the rows above say; 400 `malformed` in `loopback` mode | the same |
| QR `env` | `dev` | `prod` |
| The app's build | the Simulator's; a Mac's Debug build | a device's; a Mac's Release build |
| Store, roster, certificate, tag key, port | its own, 7444 | its own, 7443 |
| Sessions | fixture sessions on a dedicated tmux socket and a copy of the router's store | the live fleet |
| The notifier's webhook address (C7.6) | the file `ha-webhook-url` in its state directory | the login keychain's item `agent-inbox-ha-webhook` |
| Plain `http` to the webhook, where `gateway.toml` allows it (C7.6) | to a private LAN address, or one in 127/8 | to a private LAN address |
| The notifier's iPhone, `ha_iphone` (C7.7; CC-86) | any active device, its platform not asked | the same |
| `address_per_minute` in `gateway.toml`, the limit by address (C3.1's Caps) | read, in either listener mode: a whole number from 60 to 6,000, the requests a minute of one source address, with bursts of a fifth of it in whole requests; 300 with bursts of 60 where the file holds none. A value of another type or out of the range: `gateway.toml: address_per_minute must be a whole number from 60 to 6000` | refused, whatever it holds: `gateway.toml: address_per_minute is the development gateway's alone`. The limit is 300 a minute with bursts of 60 |
| Home Assistant | the fleet's fake, below | John's |
| Discord, for the copy that the launcher's development subcommands run (C8.7) | the launcher's stand-in, below: no socket is opened and John's Discord settings are not read | those subcommands are refused on live data |

- The app built for the Simulator refuses a QR code with `env=prod`, and a device build refuses `env=dev`. On a Mac, which runs both, the Debug build is the development gateway's and refuses `env=prod`, and the Release build is production's and refuses `env=dev`.
- A Mac's two builds share a bundle id, so each names its keys and its store by its environment: the keychain service `agentinbox.keys` and the store directory `AgentInbox` for the Release build, `agentinbox.keys.dev` and `AgentInbox-dev` for the Debug build, the store directory in Application Support inside the app's sandbox container. A Debug pairing never replaces a Release build's keys or store. An iPhone or iPad build keeps the one service and directory of its one environment.
- Without attestation, production cannot tell a software key from a Secure Enclave key; these refusals stop honest mistakes, and the factor and the comparison code stop the rest (§13.3).
- `software_key_refused` and `simulator_refused` are not applied to `web` (the design of 2026-11-16, 5.5): a web device's key is a WebCrypto key in either environment, and a page calls only the gateway of its own origin, so it cannot meet the other environment's.

**The development fleet and the dashboard** (§10, §18). The fixture fleet reaches every row of C3.8 that its stand-ins can show, so that the gateway's tests and the app's runs against the development gateway see every word without the live fleet:
- **`fleet.json`** (`<state>/fleet/fleet.json`), from which agent-deck's stand-in answers, holds `sessions`, hera's rows, each with the fields agent-deck lists and the catalog keeps: `status`, `substate`, `substate_detail`, `background_work` (`{"kind", "count", "task", "step", "steps", "elapsed", "source"}`, left out when nothing is in flight), `archived`, `exit_code`, `group`, `conductor_name` and `last_activity_at`; `remotes`, `[{"name": "dev-remote", "reachable": <bool>, "sessions": [<row>]}]`, whose rows carry neither `background_work` nor `conductor_name`, as a remote's do; `outputs`, `{<session id>: {"content", "timestamp"}}`; `conductors`, the director's, each steward's and `dev-ops`'s, a conductor that is neither, as `conductor status --json` gives them, beside `conductors_enabled`; and `mail`, `{"channels": [{"name", "purpose", "posts_7d", "last_post", "subscribers"}], "paused": <bool>}`. A seventh key, `holds`, an object of a session's title to the reason a key is withheld from it, is there only while `dev-fleet set <title> hold=<reason>` holds one (below), and absent while nothing is held.
- **Its sessions** include, beside the menu, prose, permission-dialog and steward sessions: one `running` with substate `running`; one `running` with a `workflow` background job; one `waiting` whose only background work is a `bash` doorbell; one with substate `usage-limit` whose `session_limit_continue_jobs` entry the fleet writes into its own `state.json`; one `error` with `auth-401`; one with `process-exited` and an `exit_code`; one `stopped`; one `queued`; one `archived`; one `running` with `hook-lag`; one with a stall page in its pass and a `progress_watch` entry; one in the `Positron` group, `dev-positron`; the director's, a Codex session whose `conductor_name` is `director`; a conductor that is neither, `dev-ops`; a second steward, `dev-quiet-steward`, whose STATUS is older than two ticks and whose steward-state.json holds `paused`; DIGEST.md and DECISIONS.md lines for `dev-steward`; and on `dev-remote`, one session whose `substate_detail` names a workflow and one whose names a shell.
- **agent-deck's stand-in** answers, beside its calls of today: `remote list --json` with `[{"name": "dev-remote"}]`; `remote sessions dev-remote --json --with-errors` with the envelope of its rows, or, while the remote is not `reachable`, `{"sessions": null, "errors": [{"remote": "dev-remote", "error": "dev-remote unreachable (development fleet)"}]}`; `remote dev-remote session output --json [--if-version <v>] <id>` and `remote dev-remote session output --pane --json <id>`, refused with exit 1 while the remote is not `reachable`, and any other call through a remote, a send among them, refused with exit 2; `session output --json` with `timestamp` beside `content` and `content_version`: the time the session's last reply was said, the `response_at` of its live state (`<state>/fleet/live/<id>.json`), stamped whenever the fixture says something new, else the time `outputs` gives, and a `content_version` made from the size and the modification time of the session's transcript file (the last bullet of the block below), so that the same words said again are another version only by the record that says them, and a session with no transcript, as each one the fleet lists beside its five panes, carries none; and `conductor status --json` with `enabled` from `conductors_enabled`. A session with no pane, one whose row has no `tmux_session`, as every session has that the fleet lists beside its five panes, on hera and on `dev-remote`, answers `session output --pane --json` with its last response as the pane's text, and a `session send` to it is refused with exit 2, nothing typed. Anything else is still refused with exit 2, and so is every call while `fleet.json` is one that an earlier build wrote.
- **agent-mail's stand-in**, `devbin/agent-mail`, answers `channels` with no name, in agent-mail's own text (C3.7) made from `mail.channels`, which the fleet keeps in the order agent-mail prints, the channels by name and each one's subscribers by name, ending with the `known sessions` line and the `bound name none; host <host>; …` line as agent-mail's does, and `doctor` with no name, which prints `paused: no` and exits 0, or `finding: paused: <path> exists, so this host sends nothing and rings no doorbell` and exits 1 while `mail.paused`. Anything else, `pending`, `signals` and `probe` among them, is refused with exit 2, nothing written. The development configuration points `agent_mail` at it, as it points `agent_deck` at agent-deck's.
- **`agent-inbox --env dev dev-fleet set`** changes the fleet while the app watches: `dev-fleet set <title> <key>=<value> …` for a session of hera's or `dev-remote`'s, one assignment or more of `status=<s>`, `substate=<s>` (`none` for no substate), `detail=<text>` (the row's `substate_detail`; empty for none), `background=<kind>[:<task>]` (`none` for no background work; refused for a remote's row, which carries none) and `archived=<true or false>`; `dev-fleet set --remote dev-remote reachable=<true or false>`; and `dev-fleet set --mail paused=<true or false>`. It rewrites `fleet.json` whole, by a temporary file and a rename, and prints what it wrote as one line of JSON; for a session it also clears the session's live `status` and `substate`, what its pane last said of them, so that the row as set is the one the stand-in lists. A session of hera's also takes `hold=<reason>`, or `hold=none` (C8.10, below): it is the line's last assignment, every later word the reason's, a word of the form `<key>=<value>` among them; the line printed is then `{"session": <row>, "hold": <reason or null>}`, and a `hold=` given alone changes no row and clears nothing of the live state. A session that has a pane also takes `queue=<on or off>`, one assignment among its others and before any `hold=`: while it is on, agent-deck's stand-in answers each send to that session that reaches its typing as agent-deck answers for a Claude session whose turn is running (C8.6), exit 0 with `success` true, `tagged` false, `submitted` false and `delivery` `queued`, the text typed into the pane and neither a prompt nor a reply written, so that the message reads `Queued; the session is working` (C11.4); `queue=off` ends that turn, and each text queued meanwhile is then John's prompt in the session's transcript with the session's reply after it, in the order they came, so that its reply is matched as any sent message's. The switch is the stand-in's own, a file under `<state>/fleet/queued/` named by the session's id and no key of `fleet.json`; the line printed is then `{"session": <row>, "queue": <"on" or "off">}`, with `hold` beside them on a line that gives both, and a `queue=` given alone changes no row and clears nothing of the live state. It is refused for a session with no pane, into which the stand-in types nothing, and a fleet written again queues nothing. The catalog's next round reads the change, and the `fleet` frame follows (C2.4). It is refused, exit 1 with its reason on stderr, by the production gateway's configuration, as `dev-fleet up` and the other dev-fleet commands are (`cli._dev_fleet`).
- **`agent-inbox --env dev dev-fleet menu <title>`** (CC-93) opens a fresh menu or dialog on a fixture session that has answered its own, a new call in its transcript and its pane started again, in the session's own form or, by a flag, one of its forms: dev-permission's `--esc`, the dialog whose No row takes no text; dev-menu's `--form`, one AskUserQuestion call of two questions drawn as Claude's multi-question dialog, a tab for each and then the review, below a line of the agent's that the call's record holds as its text. Each tab, and the review, is a router row that the stand-in's next pass registers, so that the gateway serves one item at the step of its newest row (C1.2's Form); the pane keeps its step in the session's live state (`<state>/fleet/live/<id>.json`, its `step`, 1 for the first tab and the number of questions and one for the review), by which the pass names the question; an answer to a step is keyed into the pane by R1 as any menu's is, and the review's Submit writes the call's one result, its Cancel the call's rejection. The form goes forward only, and a pane started again while its call is open begins at the first tab. dev-menu's `--seven` is a menu of seven options and Claude's two rows after them, `Type something.` and `Chat about this`, one AskUserQuestion call that names the seven, below a line of the agent's as the form's is. Claude's own tool takes four at most, and neither the router's parse nor the gateway's join counts them: the form stands in for the tools that ask more, so that an item of more than four options can be served and keyed. Two of the flags together, a form that the session has none of, a session that asks nothing and a call still open are each refused, exit 1 with the reason on stderr and nothing written, and the command is refused by the production gateway's configuration as the other dev-fleet commands are.
- **`agent-inbox --env dev dev-fleet review`** (CC-94) gives the router review a change of the fleet's own, in a repository of development's own. The stand-in for the conductor's repository is `<state>/review/conductor.git`, under the development state directory: a bare repository, made at the command's first run with `<state>/review` mode 0700, whose `objects/info/alternates` names the conductor's object directory and is written whole at each run. So it borrows the conductor's objects, holding every commit of the conductor's by reference; the one command run in the conductor's repository asks where its objects are, and nothing is written there. The stand-in is whole or it is not there: the first run builds it aside, in a directory of its own under `<state>/review`, and renames that to the stand-in's path only once its commit stands, so that a run that is refused or fails leaves nothing at that path, and whatever stood there that was no stand-in, a plain directory or a repository with no commit, gives way to a whole one. One run at a time makes a change: a run holds a lock for as long as it works, on `<state>/review/change.lock`, and a run that finds another holding it is refused. Each run adds one commit to the stand-in's branch `review`, which its HEAD names, made by git's plumbing with none of John's git configuration, so that no hook runs and nothing is signed. Its parent is that branch's head where the approved commit is an ancestor of it, or is it, and else the approved commit: a second change before an approval stands on the first, which is then a head that a later commit superseded (C3.5's `review_stale`), and a change after an approval stands on what was approved. It changes one file, `director/notify_discord.py`, by one line more at its end, `# dev-fleet review <n>: a line the development fleet added, for the review to show.`, which changes nothing that runs; its whole message is `dev-fleet: a change for the review to show (<n>)`, `<n>` one more than its parent's where the parent is such a change, else 1; and its author and its committer are `dev-fleet <dev-fleet@agent-inbox.invalid>`. The command prints one line of JSON, `{"repo", "base", "parent", "head", "file", "line"}`: the stand-in's path, the approved commit, the new commit's parent, the new commit, the file and the line added. While a stand-in stands, the development gateway's review (C3.2), a device's approval (C3.5), the count of `router_copy` in health (C10.1) and `agent-inbox --env dev approve-router` read it in the conductor's place, and one stands only while `<state>/review/conductor.git` is itself a repository whose HEAD names a commit: a directory at that path that is no repository, or a repository with no commit, is not read, and neither is any repository that encloses the state directory; where git cannot tell, the read fails, and the conductor's is not read instead: with no commit, `approve-router` takes the stand-in's head, and any commit of the conductor's own is still approved by its id. The copy is still run by the conductor's own interpreter (C8.7). The stand-in is not under `<state>/fleet/`, so `dev-fleet reset` leaves it, as it leaves the gateway's store, which may hold a copy approved from it. The command is refused, exit 1 with the reason on stderr and nothing made, while no router copy is approved or the approved copy's files do not match their hashes, and by the production gateway's configuration as the other dev-fleet commands are; it is refused too, with nothing at the stand-in's path that was not there, while the approved commit is in neither repository and while another run holds the lock, and a run in which git fails ends likewise; the production gateway reads the conductor's repository alone, whatever its state directory holds.

**The development fleet's Home Assistant** (§18; CC-65). The fleet carries a fake Home Assistant, so that the notifier, the intake and the lines of C11.5 run end to end with nothing of John's Home Assistant, his devices or the keychain; the block's last bullet names the paths that run through it in the gateway's tests alone. It is two dev-fleet commands, `ha` and `tap`, each refused by the production gateway's configuration as the others are:
- **`agent-inbox --env dev dev-fleet ha`** serves the fake's webhook, in a terminal of its own until Ctrl-C, at `http://127.0.0.1:7445/api/webhook/<id>` or, with `--port <n>`, 1 to 65535, on that port, POST only. At its first start it makes two files in the state directory, each mode 0600, and keeps them from then on: `ha-secret`, the header secret that its taps carry, 32 random bytes in base64url (C7.3), and `ha-webhook-url`, that address with a random id, which the development gateway reads at its own start (C7.6). The port reaches the gateway by that file, and `dev-fleet ha` alone writes it again: at a start, where the port that `ha-webhook-url` names is another than the one the fake is started on, 7445 without `--port`, the file is rewritten, mode 0600, with the port and its id kept, so that a start's port wins over a kept file; a file that names the port, and one that is out of form, which the fake does not serve, is left as it is, and `ha-secret` is never rewritten. A gateway that was running when the file changed posts to the address it read at its start until it is started again. A port that is not 1 to 65535 is refused, exit 1 with the reason on stderr, with nothing rewritten, printed or served. It then prints the lines that `gateway.toml` takes, none of which names a port: `ha_host = "127.0.0.1"`, `ha_secret_sha256` with the SHA-256 of `ha-secret`, `ha_user_id = "devuser"`, `ha_watch_id = "dev-watch"`, `ha_webhook_http = true`, and `ha_iphone`, left for the id of the paired device that stands for the iPhone. The gateway never reads `ha-secret`: it holds the hash alone, as production does.
- **It validates each body by the package's own rules**: the `problems` template of `homeassistant/packages/agent_inbox.yaml`, read from the package file and rendered as Home Assistant would render it, so that a body the fake takes is one the script takes. The fake renders `problems` with the script's own pattern variables, with Home Assistant's `regex_match` filter given as Python's `re.match`, and reads the rendered list as a Python literal, as the package's own tests do (`homeassistant/tests/test_ha_package.py`). One pattern is not the package's (CC-85): the fake reads a body's link by its own configuration's origin, `<origin>/item/<tag>` or `<origin>/stream` and no other address, and with no origin the native link, `agentinbox://item/<tag>` or `agentinbox://stream` (C7.1), since the package's own holds production's origin as a literal (C7.2) and takes no link of a gateway that has another origin or none; for production's origin the fake's pattern is the package's literal, character for character. Every other pattern is the package's own. It answers 200 whatever the result, as Home Assistant's webhook does, and for a body with problems it posts C7.4's `invalid_call` report to the gateway, as the script does, and shows nothing. A request's body is read as JSON only where its Content-Type holds `json`, as the webhook's trigger gives the script `trigger.json` only then. A call whose body is not a JSON object, and any body of a request under another Content-Type, is recorded with `call` `null` and the problem `call`, and reported as any body with problems is; a POST to any other id is answered 200 and not recorded.
  - `dev-fleet ha`, and the gateway's tests that render the package, as the test of each composed body against the script's template does (C7.2), need `jinja2` and PyYAML, which production never imports: they are development dependencies, named in the gateway's README beside pytest. Without them, or without the package file at `homeassistant/packages/agent_inbox.yaml` beside `gateway/` in the checkout it runs from, `dev-fleet ha` says so on stderr and exits 1.
- **It records every call** as one line of `<state>/fleet/ha/calls.jsonl`, `{"at": <timestamp>, "call": <the body as received>, "problems": [<the names>]}`, and every tap as `{"at", "tap": {"tag", "button", "action", "watch"}, "status", "response", "fallback"}`. The file holds nonces, as Home Assistant itself does; it exists only in the development state directory, and `dev-fleet reset` removes it. **The phone** is read from that record: the notification that stands under a tag is the newest `notify` body without problems under it, until a `clear` for the tag or a tap on one of its buttons other than Open, which removes it as iOS removes a card whose button ran.
- **`agent-inbox --env dev dev-fleet tap <tag> <button>`** taps a button of the notification that stands under `<tag>`, `<button>` an option key, `reply`, `read`, `done`, `later` or `open`, and posts to `/v1/ha/answer`, in `addresses` mode on the gateway's LAN listener (in `loopback` mode on its one listener, below), as the answer automation would (C7.3): the header secret from `ha-secret`, the body with the button's `id` as `action`, `reply_text` from `--text` or `null`, the notification's `action_data`, `user_id` `devuser`, `source_device_id` `dev-iphone`, or `dev-watch` with `--watch`, and `source_device_name` `Dev iPhone`, or `Dev Watch` with `--watch`: the seven keys that the automation posts. It verifies the gateway's certificate against the development `ca.pem`, as `rest_command` does (CC-2), and reads the gateway's response as JSON only where its content type is `application/json`, as text otherwise, in which the automation finds no `notified` (C7.3).
  - With no arguments it lists the notifications that stand: each one's tag, level, title, body and buttons.
  - `later` is dropped as the automation drops it, and `open` prints its `uri`: neither posts.
  - A button whose `auth` is `true` is not run without `--unlocked`, as iOS asks for the unlock first: the tap prints `needs unlock`, posts nothing and exits 1. That is the two steps of a risky answer.
  - `--stale` taps the button in the newest recorded body under the tag that carried it, though a replacement, a clear or an earlier tap has since removed it: a late tap, a replay or a voided nonce. `--action <identifier>` posts that identifier as it stands, for a forged or malformed one, and `--user <id>` and `--secret <text>` send another user or another secret, for H3 and H1; `--no-user` sends `user_id` `null`, as an event that no user's device fired carries (C7.3).
  - It then applies the automation's rule to the response (C7.3): where the automation would notify, it records its line, `Not sent: hera did not answer` or `Not sent: hera refused the answer`, as the notification that stands under the tag. It prints the status, the response's body and that line, and exits 0 for a 202, for `later` and for `open`, and 1 otherwise.
  - `dev-fleet tap --report <kind> [--detail <text>]` taps nothing: it posts C7.4's report to `/v1/ha/report` as the package would, with the header secret, `<kind>` one of the three, the detail empty without `--detail`, and the tag `null`. It is how the fleet shows `ha-limit`, by a detail that names the rate limit, and `ha-down` by a report. It is recorded as `{"at", "report": {"kind", "detail"}, "status", "response"}`, and exits 0 for a 200 and 1 otherwise.
- A tap needs no running `dev-fleet ha`, since it reads the record and posts to the gateway; stopping `dev-fleet ha` is how the fleet shows Home Assistant unreachable (C7.9).
- **In `loopback` mode** (C0.7; CC-82) the development gateway has one listener and no certificate, so `dev-fleet tap`, with `--report` as without, and the fake's reports post to `http://127.0.0.1:<port>`, the gateway's own `port`, in plain HTTP, and verify no certificate: no `ca.pem` is read. The lines that `dev-fleet ha` prints stand as they are: a request that reaches the development gateway directly carries no forwarded address, so its client's address is its peer's (C0.7), which is the `ha_host` they name.
- **What the running fleet cannot show.** No notification of phase 2C carries Reply or Done for now: a chat notifies only once it is blocking or time-sensitive (C7.8), which only a declaration makes it (C8.12), and no card carries Reply (C7.2). Until the gateway reads declarations, the chat's row of C7.2's table is composed, and the `reply` and `done` paths of the intake run end to end, through the fake's own validation, record and tap, in the gateway's tests alone, from a stored `chat` item whose `blocking.value` the test sets; `dev-fleet tap` takes `reply` and `done` for the day a notification carries them, which `dev-fleet declare` brings (below). `ha_source` is shown by a `gateway.toml` whose `ha_host` is another address than the fake's, and `nonce_expired` only in the gateway's tests, under their clock.

**The development fleet's push service** (the design of 2026-11-16, section 11; CC-92). The fleet carries a fake push service, so that web push (C7.10) runs end to end on the development gateway, its encryption and its token read from the receiving side, and no real push service is ever called from development. It is one dev-fleet command, `push`, refused by the production gateway's configuration as the others are:
- **`agent-inbox --env dev dev-fleet push`** serves the fake, in a terminal of its own until Ctrl-C, at `http://127.0.0.1:7446` or, with `--port <n>`, 1 to 65535, on that port, and its one route is `POST /push/<token>`. `--port <n>` goes with `--new` (below) or with none of the three flags, where it is the port the fake serves on, and is refused with `--answer` and `--calls`. The development gateway takes its endpoints, loopback over `http` with a port, a form that production refuses as `malformed` (C7.10's Hosts), and the audience that a token names for it is `http://127.0.0.1:<port>`, the port that the call arrived on.
- **Its subscriptions are its own.** `dev-fleet push --new` prints one as one line of JSON, `{"endpoint", "p256dh", "auth"}`, as a browser's `PushSubscription` gives one: the endpoint `http://127.0.0.1:7446/push/<token>`, or with `--port <n>`, 1 to 65535, on that port, the token 22 characters of base64url; `p256dh`, a new P-256 key's public point in 87 characters; and `auth`, 16 random bytes in 22. A test stubs a browser's `PushManager.subscribe` with it. The fake keeps the key's private half and the `auth` under the token, which is how it opens what is sent there, on whatever port it is then served. `--port <n>` goes with `--new`, where it is the port the endpoint names, or with none of the three flags, where it is the port the fake serves on, and is refused with `--answer` and `--calls`: a subscription made for a fake that is served with `--port <n>` is made with the same `--port <n>`.
- **Its three files** are in `<state>/fleet/push/`, each mode 0600 in a directory of mode 0700: `subscriptions.json`, by token the private key and the `auth` of each subscription it has made; `answer.json`, `{"status", "retry_after"}`, what it answers; and `calls.jsonl`, its record. The private keys are those of test subscriptions, which no browser holds; the three exist only in the development state directory, and `dev-fleet reset` removes them, after which no earlier subscription is known.
- **It judges each call in one order**, and the first of these that holds is the call's problem and its answer: a token that `subscriptions.json` does not hold, 404, `token`; a `Content-Encoding` other than `aes128gcm`, or a `TTL` that is absent or is not one to ten digits and nothing else, 400, `encoding`; an `Authorization` that is not, whole, `vapid t=<jwt>, k=<key>` (C7.10's token) with a token that verifies under `k`, ES256, whose header is `{"typ":"JWT","alg":"ES256"}`, whose `aud` is the fake's own audience, whose `exp` is after the time of the call and at most 86,400 s on, and whose `sub` begins `mailto:` or `https:`, 403, `vapid`; a body that the token's keys do not open as one `aes128gcm` record of RFC 8291, 400, `decrypt`; and a plaintext that is no JSON object, 400, `payload`. Whose key `k` is, is not asked: the fake holds no VAPID key.
- **Its four answers.** A call with no problem is answered 201, or what `dev-fleet push --answer <status>` last set, `<status>` one of 201, 404, 410 and 429, from then on until it is set again; `--retry-after <seconds>` beside it gives a 429 its `Retry-After` header, which no other status carries. The body was opened and the payload recorded whatever the answer is. No response has a body.
- **It records every call** to its route as one line of `calls.jsonl`, `{"at": <timestamp>, "token", "status", "ttl", "topic", "urgency", "vapid", "payload", "problem"}`: `ttl` the header as a number, `null` for one out of form; `topic` and `urgency` the headers as they came, `null` where absent; `vapid` `ok` or `refused`, judged for every call; `payload` the decrypted object, in the clear, `null` for a call with a problem; and `problem` its word, or `null`. The record holds no `Authorization` value. `dev-fleet push --calls` prints it, oldest first, one line of JSON for each call.
- `--new`, `--answer` and `--calls` each serve nothing and need no running fake, since each reads or writes the fake's files. Two of the three together, `--retry-after` without `--answer` and `--port` with `--answer` or with `--calls` are each refused, exit 1 with the reason on stderr, as is a port that is not 1 to 65535; an `--answer` that is none of the four is a usage error. Stopping `dev-fleet push` is how the fleet shows a push service that cannot be reached.

**The development fleet's holds, records and declarations** (§18; C8.10, C8.11, C8.12). The fixture fleet shows a withheld key, a steward's record and a declared question without the live fleet, a live steward or a session that runs the tool:
- **A hold.** `dev-scan` takes the page kind `held` (C8.7), so that a fixture session's notice of a withheld key is registered, stands through the passes that carry its hold, and clears with `Hold ended {time}` at the first pass that carries it no more. `dev-fleet set <title> hold=<reason>` makes the fixture session's next passes carry the hold, and `hold=none` ends it.
- **A record.** `dev-steward`'s files hold `questions/dev-1.json`, a record of C8.11 for its question dev-1, with a consequence for each option, option A recommended, the item `dev-pin` in `blocks` and `time_sensitive` `false`; its steward-state.json holds `text_version` 2 and `topic_since`, the stamp of the fleet's making, and the record's `opened` is that stamp, so that the record is its topic's (C8.11); its CLAUDE.md holds the line `Text version: 2`. The fixture steward rewrites the record closed when dev-1 is answered or dropped, in the write that appends its DECISIONS.md line. `dev-fleet ask` has the fixture steward ask again: the same question, with the same two options, under `dev-<n>`, n one more than the highest it has asked, with a record `questions/dev-<n>.json` of the same form, opened at the asking, its row in the Questions table of its ledger at John's rung, and a response of its session's that ends with the question's line, said to no prompt; it prints the id, and the steward answers, drops and closes that question as it does dev-1. While a question of the steward's is open it asks nothing and writes nothing: it says `the steward has a question still open: answer it first` on stderr and exits 1. `dev-fleet ask --drop` closes the open one as a drop closes it, by the fixture steward's own drop, the drop's line appended to DECISIONS.md and the record rewritten closed by it, with nothing typed into a pane and nothing said by the session; it prints the id it closed, or nothing where none was open, and exits 0. Any other word is refused, `dev-fleet ask takes --drop or nothing`, and both are refused by the production gateway's configuration as the other dev-fleet commands are. `dev-quiet-steward` writes none.
- **`agent-inbox --env dev dev-fleet declare <title> <inbox-declare's arguments>`** declares for the fixture session `<title>`: it writes a record of C8.12 into the development gateway's spool, `<state>/declarations/`, made by the tool's own functions from those arguments, `build_record` and `write_record`, which it loads from `tools/inbox-declare` by that file's path in the checkout (C8.12), its `tmux_session` the fixture's and its `at` the time now. Then it makes a response that ends with the ask the session's live response (`<state>/fleet/live/<id>.json`), which the stand-in serves over `fleet.json`'s `outputs`, and appends it to that session's transcript, stamped a moment later, as the stand-in's `session send` says a reply; `outputs` is not written. With `--menu`, given before the title or first after it, it writes the record alone, for a `dev-fleet menu` that follows. It prints the record's id, and it is refused by the production gateway's configuration as the other dev-fleet commands are.
- The stand-in's `session send` takes a declared poll's label as it takes any message, and appends its scripted reply.
- **The stand-in's `content_version`.** agent-deck's stand-in makes `content_version` from the size and the modification time of the session's transcript file, as agent-deck does, and no longer from the response's text, so that it moves with any record appended. The gateway's tests cover a version that moved under an unchanged response, and a session whose read carries none (C8.12).

**The development fleet's discussions** (§18; C8.3, C8.4, C8.7; CC-74). The fixture fleet shows a reply bound by what the chat showed, a later message and a message shown after a hold, with nothing of John's Discord read or reached:
- **Discord is stood in.** Every development subcommand of the launcher runs the copy with Discord stood in (C8.7): the copy's own `save`, `publish`, `post` and `show_current` run as they run live, each post is answered by the launcher itself with a message id on Discord's clock, and its receipt stands in the fleet's own discussion store, from which the development gateway reads it as production reads the live one (C8.3). No development subcommand opens a socket or reads John's Discord settings, and a test of the launcher's own proves both.
- **`agent-inbox --env dev dev-fleet bind <title>`** binds the fixture session `<title>` a discussion through the launcher's `dev-bind` and prints the discussion's id. With no flag the discussion is a thread's without a thread, `active`, opened a minute before: nothing is posted for it, and nothing is shown after a hold there (C8.3). With `--channel` it has a main-channel surface: `dev-bind` is given `surface` `channel` and, as `human`, the request that it is given as `request`, the human request of the session's transcript, and the copy's `publish` posts its opening to the stand-in, so that the discussion takes replies, a hold in it is followed by the session's current message, and a later message is posted under it.
- **`agent-inbox --env dev dev-fleet later <title> <text>`** makes the fixture session `<title>` say `<text>` as a further completed response, with no prompt of John's before it: the response is made the session's live response and appended to its transcript as the assistant's turn that ends, as `dev-fleet declare` makes the response that asks (above), and `outputs` is not written. It then reads the session as the scanner's registration reads one, by the copy's own `question` read (C8.7's `transcript`), and runs the launcher's `dev-later` with `<text>` as `context`, the read's `observed_request_id` as `request` and its `human_request_id` as `human`. It prints `dev-later`'s object as one line of JSON. It is refused, exit 1 with its reason on stderr, where `dev-later` ends so, the session having no main-channel discussion under that request, and by the production gateway's configuration as the other dev-fleet commands are. A text of no words, none given or white space alone, is refused so too, with or without `--unposted`, before the session says anything, as a title that is no fixture session's and a fleet that is not up are. With `--unposted`, given before the title or first after it, the session says `<text>` and nothing more is done: no read is made, `dev-later` is not run, no row is made, and it prints `{"discussion_id": null, "digest": null}`. The chat then gains the response only as the message shown after the next hold of a turn in a main-channel discussion of the session (C8.4), a `shown` row that repeats no message of the chat (C8.3). That is how the fleet shows such a message: without the flag the session's current message after a hold is the opening, a turn's reply or a later message, which the chat holds already, and an equal shown message makes none. Until that hold the response stands under a request that the chat does not know, as a live session's does before the scanner's pass registers it, so rule 5's read may close the chat `Answered in the pane` meanwhile (C1.8), and the shown message brings it back (C8.3).
- The fleet's loop is as it is for every discussion: `dev-tick` runs the copy's worker, and the worker's hold of a turn in a main-channel discussion records the session's current message and posts it to the stand-in (C8.4). A hold after a send is shown by a one-use switch of the fleet's own, which has no command and is armed by the tests alone (`fleet.fail_next_send`): the next `session send` that agent-deck's stand-in would type into the named fixture session's pane exits 1 where its typing would begin, with nothing on stdout, nothing typed and no record written, and the switch is off again. The worker calls the send only once it has claimed its turn, so it holds that turn `uncertain`, though nothing of the reply landed, and shows the session's current message, which joins the chat though it repeats the chat's last (C8.3). The switch is a file under the fleet's state, `<state>/fleet/send-fails/<session id>`, which nothing but the stand-in reads; a fleet as written has none, and a production configuration cannot arm it. The fleet's pass names a question that is a discussion's own message, its opening, a turn's reply or a later message, by that discussion, so that it is the chat's own message and folds no second one (C8.3). A question that is none of them, as the last line of what `dev-fleet later --unposted` has the session say, is paged with no discussion and folds into the session's chat as a prose question's message (CC-9), one that the director does not hold: a reply written under it while it is the chat's newest goes by the direct route, typed bare on the pane, and is held while a turn of the discussion is unsettled (C3.4, C8.6, CC-75).

## 5. The display digest (§4.9, §13.5; CC-27)

### 5.1 What it covers

The digest is the SHA-256, as 64 lowercase hex, of the canonical JSON (C5.2) of the object below. Every key is always present.

```json
{
  "v": 1,
  "id": "<item id>",
  "kind": "poll | yesno | chat | notice",
  "ask": "<item.ask, or null>",
  "options": [{"key": "<key>", "label": "<label as shown>"}],
  "command": {"text": "<command.text>", "warning": "<command.warning, or null>"},
  "asker": {"session_id": "<or null>", "title": "<as shown, or null>", "host": "<host>"},
  "router": {"row_id": "<12 hex>", "question_index": 0, "fingerprint": "<64 hex>"},
  "binding": "<discussion id, or null>"
}
```

| Key | Value |
|---|---|
| `v` | 1. A change to the object's composition bumps it, and both sides change together |
| `options` | every option shown, enabled or not, in the item's order (the order the gateway serves, which the bytes of D3 fix; a screen may show one first without changing the digest); `[]` when none |
| `command` | `null` unless the item is a permission dialog |
| `router` | `null` unless the item is a router card; then the current step's row, its `question_index`, and the row's `fingerprint` |
| `binding` | `chat.binding` for a chat, else `null` |

- A steward question is bound by its id, which holds the q-id.
- A declared poll is bound by its id, which holds its declaration's; its `command`, `router` and `binding` are `null`. A declaration that decorates a card or a chat (C8.12), and a steward's record (C8.11) that adds a description or a star, change nothing that the digest covers.
- Recommendation marks and option descriptions are left out, as §4.9 lists only keys and labels.
- The gateway computes it from the item as it stands, after the sanitizer; the app computes it from what it rendered.
- A notification's nonce records the digest at the time of the send (C7.5).
- The app should check, in debug builds, that its digest equals the item's `display_digest`.

### 5.2 Canonical JSON (RFC 8785, restricted)

1. **Values.** Objects, arrays, strings, integers within ±(2^53 − 1), `true`, `false` and `null`; nothing else, and no floating-point number.
2. **Objects.** Members sorted by key in ascending order of the keys' UTF-8 bytes. Keys are ASCII, so that order is RFC 8785's UTF-16 order. No duplicate keys.
3. **No whitespace** outside strings.
4. **Strings.** Escape `"` as `\"` and `\` as `\\`; U+0008 as `\b`, U+0009 as `\t`, U+000A as `\n`, U+000C as `\f`, U+000D as `\r`; every other code point from U+0000 to U+001F as `\u00xx` in lowercase hex. Write every other code point literally in UTF-8: `/`, U+007F, U+2028 and everything beyond ASCII.
5. **No normalization.** Strings are hashed exactly as served. Swift takes the bytes from `String.unicodeScalars` or `.utf8`, and never from a normalized form.
6. **Integers** in shortest decimal: `-` for a negative, no `+`, no leading zeros, `0` and never `-0`.
7. **The output** is the UTF-8 bytes, and the digest is their SHA-256.

- **Python**: `json.dumps(doc, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")`, after asserting that no value is a float. It meets rules 2 to 7 for these documents.
- **Swift**: a small hand-written serializer over a JSON value enum, about 50 lines. Never `JSONEncoder` or `JSONSerialization`, whose key order and escaping are not this.
- Both are checked against vectors D1 to D3 in C12, which an independent Swift implementation and Python reproduced on 2026-11-07.

## 6. Pairing (§13.3; CC-29 to CC-31)

### 6.1 The QR code

`agent-inbox pair --name iPhone`, after hera's factor, prints a QR code that encodes this URL (CC-29):

```
agentinbox://pair?v=1&env=prod&gw=hera&code=<22>&lan=<ipv4>:<port>&wg=<ipv4>:<port>&pin=<64 hex>&exp=<unix seconds>
```

| Field | Meaning |
|---|---|
| `v` | 1 |
| `env` | `prod` or `dev` (C4.6) |
| `gw` | the gateway's name, shown on the phone as data on one line: not empty, at most 64 Unicode scalars, none of them a control, line or paragraph separator, or format character; any other `gw` makes the link malformed |
| `code` | the one-time code: 128 random bits, base64url without padding. Valid 5 minutes and consumed on first use; the gateway keeps only its SHA-256 |
| `lan`, `wg` | the two listeners, each an IPv4 address in 10/8, 172.16/12, 192.168/16 or 100.64/10, or in 127/8 when `env` is `dev`; the app tries `lan` first, and refuses a link with a listener anywhere else with `pair_code_invalid`'s line |
| `pin` | the leaf certificate's SPKI SHA-256, hex (CC-2) |
| `exp` | the code's expiry, Unix seconds |

Because the code is a URL, the Camera app can open the app with it. The app's own scanner reads the same string. `agent-inbox pair` also prints the link alone on its own line, and a Mac, which has no scanner, takes it opened (`open '<link>'` at hera's terminal, or a click) or pasted into its pairing screen, by its Paste button, Edit > Paste or ⌘V; the app reads a pasted link with surrounding whitespace trimmed, and any other text is no pairing link. Where a Mac holds both its Debug and its Release build, which share the bundle id and the `agentinbox` scheme, `open '<link>'` hands the link to whichever build Launch Services prefers, so the link is opened by the build meant, `open -a '<that build's app>' '<link>'`, or pasted; the two builds also share one sandbox container, kept apart within it only by their store directories and keychain services (C4.6). The link is the same either way, and so is everything after it.

A link that arrives while the device keeps a pairing asks `Replace this device's pairing?` before anything of it changes. When the link's `pin` is not the kept pairing's, or the kept pairing cannot be read, the question says `This code is for a different gateway. Replace the pairing only if you just ran agent-inbox pair on hera.` and, under it, the link's `gw` and its two listeners, `hera · 192.168.1.10:7443 · 10.100.0.1:7443`; a pairing it then commits wipes the device's store, outbox, drafts, audit checkpoint and journal, as a revocation does (§13.7). A pairing with the same `pin` keeps all of them. The first link that waits for John's answer is kept, and any later one is let go until he answers. On a Mac, where any process John runs can open or paste a link with no tap, a link for another pairing than the one in progress waits for the same answer while that pairing runs, with the link's `gw` and listeners under the question, after the different-gateway line when its `pin` is not the running pairing's; a link the build refuses, malformed, expired or another environment's, asks nothing and leaves the pairing in progress as it is, as on an iPhone; and the confirm step shows the running pairing's `gw` and listeners beside the code.

**The web link** (CC-79; the design of 2026-11-16, 5.2). In `loopback` mode (C0.7) `agent-inbox pair --name <name>`, after hera's factor, prints a QR code of this link, and the link alone on its own line:

```
<origin>/pair#<code>
```

`origin` is `gateway.toml`'s (C0.7) and `code` the one-time code, as the native link's is. The code is in the fragment, which reaches no server and no log. A development gateway whose `origin` is not its loopback address prints its loopback link, `http://127.0.0.1:<port>/pair#<code>`, on the next line. The link has no `pin`, `env`, `gw` or `exp`.

The terminal's side of it (CC-79; the design of 2026-11-16, 5.2 and 5.3), in `loopback` mode:

- **The name.** `--name` is the device's name (C6.2). The terminal keeps it with the code, in the code's row, as the sanitizer leaves it (C0.4) with each run of whitespace made one space and none at either end, and hera's factor is asked with the name so kept. A name that keeps nothing visible is refused before the factor, `--name must hold something visible`, exit 1, and no code is issued. So is a name that, so kept, is longer than 64 characters, `--name must be at most 64 characters`: the name rides in the roster of every sync (C6.5).
- **No rekey.** `--rekey` is refused before the factor, `a web device has no roster key: --rekey is the native app's`, exit 1 (C6.4).
- **Both links.** A development gateway that staging fronts, whose `origin` is not its loopback address, prints two links, each alone on its own line: `origin`'s first, of which the QR code is drawn, and the loopback link after it, which a browser on hera opens. A pairing may name either origin (C6.2), and each shows its own comparison code (C6.3). A gateway with one origin prints the one link.
- **The older entry.** After `paired <device id>` the terminal offers to revoke each other device of the roster that is `active`, of platform `web` and of the same name, the names compared as the roster keeps them, the oldest paired first, so that a browser paired again after its key was lost leaves no dead entry behind. It asks `Revoke the older Phone Safari (7c1e2b9a40d3, paired 2026-11-07T22:20:05.311Z)? [y/N] `: the device's name, its id and its `paired_at` (C6.5). On `y` or `yes` the device is revoked as the terminal revokes any (C3.6) and `revoked <device id>` is printed; anything else, the end of input included, leaves it as it is. The offer asks for no factor, as `agent-inbox revoke` asks for none, and the exit is 0 whatever is answered. A device of another name, of another platform, pending or revoked is never offered. Where the device revoked is the one that `ha_iphone` names, its nonces and the queue go with it (C7.7), and stderr says `<device id> was ha_iphone in gateway.toml: Home Assistant's notifications are off until that key names an active device`: the line is of Home Assistant's path, which is the one that device carries. Where `ha_iphone` holds a pairing's name (C7.6; CC-95) and the browser just paired carries it, the new pairing has been the iPhone from its confirmation, being the newest of its name (C7.7), with no change of `gateway.toml` and no restart, and Home Assistant's path was never off: the older entry's revocation here is no revocation of the iPhone, so no nonce goes with it and nothing is said on stderr, and nothing changes for the path whether the offer is taken or declined. Where the older entry is revoked first, by `agent-inbox revoke`, and the browser paired after, the revocation says C11.13's line for a name, `<device id> was the phone, which ha_iphone names as <name>: Home Assistant's notifications are off until a browser is paired under that name`, and the pairing that follows says nothing more.

### 6.2 `POST /v1/pair`

The app asks for the Local Network permission before this call, in the foreground (§13.1). It pairs only with keys never enrolled before: the two made at first launch for its first pairing, and fresh ones, replacing the old, for any later pairing, so that a revoked key never returns (CC-31). The request is signed with the new `sig` under `keyid="pair:<sig_key>"`, and the TLS connection is pinned to `pin`.

```json
{"code": "day6-mTEWr8OgGabwfPAjg", "name": "iPhone", "platform": "ios", "model": "iPhone17,1", "os": "26.2",
 "key_storage": "secure-enclave", "roster_guard": "biometry",
 "sig_key": "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU",
 "roster_key": "BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E",
 "build": {"commit": "<40 hex or dev>", "profile_expires_at": "<timestamp or null>"},
 "rekey": null}
```

- `platform` is `ios`, `ipados`, `macos` (the Mac Catalyst build, §11), `simulator`, or `web`, a browser, whose body is given below. A Mac's `model` is its `hw.model` identifier, such as `Mac16,10`, and its `os` the macOS version. `sig_key` and `roster_key` are uncompressed P-256 points, base64url without padding.
- `roster_guard` names what guards the roster key (C4.4): `biometry` (Face ID, or a Mac's Touch ID), `companion` (Apple Watch approval on a Mac without Touch ID) or `user-presence` (a Mac's login password, where it can make neither). A body without it, or with `null`, reads as `biometry`, which every iPhone and iPad build declares; any other value is 400 `malformed`. Both gateways accept all three, and the roster shows the guard (C6.5). Like `key_storage`, it is the device's own word, which no attestation proves (§13.3).
- Success is 202:

  ```json
  {"device_id": "7c1e2b9a40d3", "state": "pending", "awaiting": ["terminal"], "comparison_code": "239620", "gateway": "hera", "env": "prod"}
  ```

- Errors: 401 `pair_code_invalid` (one code for unknown, used and expired); 403 `software_key_refused`, `simulator_refused`; 409 `key_reused` (a key already registered to any device, revoked ones included); 422 `malformed_key` (not a point on P-256).

**A web device's body** (CC-79; the design of 2026-11-16, 5.1, 5.2 and 5.6 row 8). A browser pairs as a device of platform `web`, with the one key it has (C4.4), signed under `keyid="pair:<sig_key>"` as any pairing is; no connection of its is pinned, TLS ending at hera's nginx (C0.1):

```json
{"code": "day6-mTEWr8OgGabwfPAjg", "name": null, "platform": "web", "key_storage": "webcrypto", "roster_guard": "none",
 "sig_key": "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU",
 "roster_key": null, "origin": "https://inbox.hera.lan",
 "build": {"commit": "<64 hex>", "profile_expires_at": null}, "rekey": null}
```

- A body whose `platform` is `web` is taken by a gateway in `loopback` mode alone (C0.7), and a body of any other platform by one in `addresses` mode alone (C4.6); else 400 `malformed`.
- A `web` body carries `key_storage` `webcrypto`, `roster_guard` `none` in so many words (for it a guard missing or null does not read as any), `name` null, `roster_key` null, `rekey` null, and `origin`; else 400 `malformed`.
- A body of any other platform carries neither `webcrypto` nor the guard `none`; else 400 `malformed`. Its `name`, its `roster_key` and its `roster_guard` are read as above, and an `origin` in it is a key not known, which is left out (CC-3).
- `origin` is the page's `location.origin`: a text that is one of the origins the gateway accepts, exactly as written, no letter's case changed and no final slash added or dropped. They are `gateway.toml`'s `origin` and, for a development gateway whose `origin` is another, its loopback address, `http://127.0.0.1:<port>`, beside it (C0.7, C6.1). Any other text, and a value that is no text, is 400 `malformed`. The comparison code covers it (C6.3).
- `build` is `null`, or the bundle's id as `commit`, 64 lowercase hex, with `profile_expires_at` `null` (C9.4; CC-80); else 400 `malformed`.
- The device's name is the terminal's: the `--name` given to `agent-inbox pair`, kept in the code's row and cleaned as a name a device gives itself is (C0.4).
- Success is 202 with the body that every pairing's success has, its `awaiting` `["terminal"]` whatever the roster holds (C6.4) and its `comparison_code` version 2's (C6.3).
- The body's shape is judged first, as any pairing's is. Then, in this order, the first failure is the refusal: the code, one issued, unused and unexpired, for no rekey, whose row keeps a name, else 401 `pair_code_invalid`; `sig_key` a point on P-256, else 422 `malformed_key`; the signer `pair:<sig_key>`, else 401 `signature_invalid`; the key never enrolled, else 409 `key_reused`. `software_key_refused` and `simulator_refused` are not asked of a `web` body (C4.6). A body refused spends no code.

### 6.3 The comparison code (CC-30)

```
input = "agent-inbox pair v1" LF code LF sig_key LF roster_key LF pin      (UTF-8; the exact strings above)
h     = SHA-256(input)
code  = (the first 8 bytes of h as a big-endian unsigned integer) mod 1,000,000, as six digits with leading zeros
```

- The app computes the code itself and compares it with `comparison_code`; on a difference it stops with "Pairing failed: codes differ". It then compares `env` with its build's own gateway (C4.6), whatever the link said, and on a difference stops with the line for a link of that environment, `This code is for the development gateway.` or the production one, keeping nothing.
- It shows `Confirm on hera: 239 620`. The terminal shows the same code and asks John to confirm the match, naming the device as it named itself, its platform and its roster key's guard, and, for a rekey that changes the guard, the guard it replaces (C4.4): `Confirm on Mac (macos, roster key: login password, was Apple Watch): 239 620 matches? [y/N]`. That confirmation takes hera's factor again (CC-31), so no process that can type into John's terminal or read its QR code can enrol a key of its own.
- Until then the device is `pending`. The app polls `GET /v1/sync` every 2 s, which answers 403 `device_pending` with `args.awaiting`. It succeeds once the device is active.
- A pending device not confirmed within 10 minutes of its POST is dropped.
- Vector P1 in C12 has every input and the result, 239620.

**A `web` pairing** (CC-79; the design of 2026-11-16, 5.2) takes version 2 of the code, over the code, the key and the origin:

```
input = "agent-inbox pair v2" LF code LF sig_key LF origin      (UTF-8; the exact strings of the body)
h     = SHA-256(input)
code  = (the first 8 bytes of h as a big-endian unsigned integer) mod 1,000,000, as six digits with leading zeros
```

`origin` is the pairing body's (C6.2), so that a page served under another name shows another code. Vector P2 in C12 has every input and the result, 648943 under production's origin, `https://inbox.hera.lan`; it gives beside it the same vector under staging's origin, 996768, and under the origin production had until 2026-11-18, 170315.

- The terminal shows the code and asks John to confirm the match, naming the device as the terminal named it (C6.2) and its platform, and saying that it has no roster key: `Confirm on Phone Safari (web, no roster key): 239 620 matches? [y/N]`. That confirmation takes hera's factor again (CC-31), as every pairing's does.
- The page computes the code itself and compares it with `comparison_code`, as the app does, and then polls as the app does: `GET /v1/sync` every 2 s, which answers 403 `device_pending` with `args.awaiting` until the device is active. A pending web device not confirmed within 10 minutes of its POST is dropped.

### 6.4 A second device, and a rekey

- **A second device** awaits `["terminal", "device"]`: after the terminal, an enrolled device must approve it with `roster` (`POST /v1/devices/{id}/approve`, C3.6). It is a second device where the roster holds an active device that has a `roster` key: an active web device, which a store holds that was served in `loopback` mode before, approves nothing (below), and beside such devices alone a native pairing awaits the terminal alone, `["terminal"]`. The app offers Approve only on a pending device whose `awaiting` is exactly `["device"]`, the terminal having confirmed it. It records that device among those it saw approved before the signed call goes, and forgets it again only when the call surely never went (hera refused it, or the key did not sign); it never reads `approved_by` for this.
- **A rekey** after a change of the enrolment that guards the `roster` key, Face ID's, Touch ID's or a Mac's Apple Watch's (§13.3), starts with `agent-inbox pair --rekey <device>` at hera, with the factor and a QR code. The app takes that link as a rekey for as long as it keeps the change: by the alarm it raised for it, acknowledged or not, and for a Mac's Apple Watch by the change itself, which it keeps after the acknowledged alarm is pruned. The device posts `POST /v1/pair` signed `<device>.sig`, with `rekey` set to its own id, `sig_key` its enrolled key, and `roster_key` the new one. The comparison code covers the new key, and the terminal confirms it as before.
- **A web device** (C6.2; CC-79; John's J19) awaits the terminal alone, `["terminal"]`, whatever the roster holds: the terminal confirms every browser, with hera's factor twice where hera has one (C4.6), and that confirmation makes it active. It is approved by no device and approves none, having no `roster` key (C4.4). A rekey is not open to it: it has no roster key to replace, its body carries `rekey` `null`, and a gateway in `loopback` mode takes no other platform's body (C6.2). At the terminal `agent-inbox pair --rekey <device>` is refused before the factor for a web device in either mode, as over a store that now serves `addresses` mode: `a web device has no roster key: --rekey is the native app's`, exit 1.

### 6.5 The Device object (roster)

| Field | Type | Values |
|---|---|---|
| `device_id`, `name` | string | a web device's `name` is the terminal's `--name` (C6.2) |
| `platform` | string | `ios`, `ipados`, `macos`, `simulator`, `web` |
| `key_storage` | string | `secure-enclave`, `software`; `webcrypto` for a web device, and for no other |
| `roster_guard` | string | `biometry`, `companion`, `user-presence`, as the device declared it at its pairing or its latest rekey (C6.2); `biometry` for a device whose pairing declared none; `none` for a web device, which has no roster key, and for no other |
| `state` | string | `pending`, `active`, `revoked` |
| `awaiting` | [string] | `terminal`, `device`; `[]` once active |
| `paired_at`, `revoked_at` | timestamp | |
| `approved_by` | string | `terminal`, or `device:<id>` |
| `sig_key_sha256`, `roster_key_sha256` | string | SHA-256 of each key's 65 bytes, hex; `roster_key_sha256` is `null` for a web device, which has no roster key (C4.4) |
| `build` | object | `{"commit", "profile_expires_at"}` as the device last reported it, or `null`; for a web device `{"commit": <the bundle id, 64 hex>, "profile_expires_at": null}` (C9.4) |
| `rekey_pending` | boolean | `true` while a rekey begun at hera for this device awaits the terminal's confirmation (the device stays active for its sig key; its roster calls are refused `roster_required`), else `false`; the app ends its rekey flow when its own entry turns `false` with a changed roster key (added 2026-11-08) |

## 7. Home Assistant (§9, §14.1, §14.2; slice 2)

### 7.1 Tag, group and link (§4.9, §9.6; CC-33, CC-57)

- `tag` is HMAC-SHA256(tag key, UTF-8(item id)), its first 16 hex characters.
- `group` is HMAC-SHA256(tag key, UTF-8(`"group:"` + session id)), its first 16 hex characters. Every health notice uses the literal group `health`.
- The tag key is 32 random bytes in hera's login keychain (§18). The development gateway has its own.
- The link is `<origin>/item/<tag>`, or `<origin>/stream` for a summary, `origin` the gateway's own (C0.7), in `loopback` mode (CC-85; the design of 2026-11-16, 5.6 row 14 and 10.1): a page of the web client, which finds the item by its tag (C3.2) and opens the stream for a tag it does not find. In `addresses` mode, which has no origin, it is `agentinbox://item/<tag>` and `agentinbox://stream`, as before: the app syncs, then finds the item whose `tag` matches, and an unknown tag opens the stream. A body's measures (C7.2) are taken with the link that it is sent with.
- An item's notification, and every replacement and clear that follows it, carries the item's `tag` (C1.1) and the group of its `asker.session_id`. An item with no session, as each of the gateway's own notices is, uses `health`.
- **The summary** (C7.8) is no item's. Its tag is HMAC-SHA256(tag key, UTF-8(`"summary"`)), its first 16 hex characters, and its group HMAC-SHA256(tag key, UTF-8(`"group:summary"`)), likewise. No item id and no session id has either form (C0.5), so neither collides with an item's. Its link is the stream's: `<origin>/stream` in `loopback` mode and `agentinbox://stream` in `addresses` mode.
- Vector H1 in C12 gives the four derivations for one key.

### 7.2 The webhook the gateway posts (§14.1; CC-34, CC-58)

The URL is Home Assistant's local-only webhook, `…/api/webhook/<id>`, which accepts POST only; the address is a secret in hera's login keychain. The gateway posts one of two bodies. C7.6 says where the address is kept and how the call travels. Each body is posted as compact JSON in UTF-8 with `Content-Type: application/json`; a notify body holds exactly the ten keys of the example below, and each of its buttons exactly the seven, since the script refuses a body with a key more or a key less.

**Notify:**

```json
{
  "v": 1, "op": "notify",
  "title": "POLL · ares-pipeline · hera",
  "body": "Write the migration for file (2) only, or both?\n★1 File (2) only · 2 Both files — one migration · 3 Neither: leave café as is\nNo deadline. The session waits.",
  "level": "active",
  "tag": "2805c8d5d9dfcc11",
  "group": "5d792aa5e3315692",
  "url": "https://inbox.hera.lan/item/2805c8d5d9dfcc11",
  "action_data": {"tag": "2805c8d5d9dfcc11"},
  "buttons": [
    {"kind": "answer", "id": "AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg", "title": "1 File (2) only ★", "auth": false, "destructive": false, "placeholder": null, "uri": null},
    {"kind": "answer", "id": "AINBOX:2805c8d5d9dfcc11:2:q2Lm0s8VbN4cX7zR1tY5wA", "title": "2", "auth": false, "destructive": false, "placeholder": null, "uri": null},
    {"kind": "answer", "id": "AINBOX:2805c8d5d9dfcc11:3:Zp3kR8vT1yW6nB0dF4hJ2A", "title": "3", "auth": false, "destructive": false, "placeholder": null, "uri": null},
    {"kind": "open", "id": null, "title": "Open", "auth": false, "destructive": false, "placeholder": null, "uri": "https://inbox.hera.lan/item/2805c8d5d9dfcc11"}
  ]
}
```

This is the routine poll of C1.7 (D1): a recommended option, so §9.3's order is the recommendation, the others in order, then Open. Labels 2 and 3 run past 20 characters, so their buttons carry the key alone and the body spells them out.

**Clear:**

```json
{"v": 1, "op": "clear", "tag": "2805c8d5d9dfcc11"}
```

- **The gateway composes the text** (§9.3), from the item as it serves it, after the sanitizer (C0.4). Every fixed word of it is a line of C11.11, and a character, here and in every limit of this section, is a Unicode scalar value.
  - The title is the row's: the kind label, `!` after it for a risky or protected item, the asker's title and the host (`YES/NO ! · ingest-worker-2 · andoria-08`). The kind label is `POLL`, `YES/NO`, `CHAT` or `NOTICE`, for `poll`, `yesno`, `chat` and `notice`; the mark is ` !` while `risk.level` is `risky` or `protected`; the parts are joined by ` · `. A title whose asker has no title (C11.0), or that would pass 100 characters, or that would hold a tab or a line break, leaves the asker's title out, `POLL · hera`. A title that cannot name its host either, that form too passing 100 characters or holding a tab or a line break, is the kind label alone, `POLL`, with no mark, and its item takes Later and Open.
  - The body has up to four LF-separated lines: the ask; every option as `<key> <label>` joined by ` · `, with ★ before the recommended one; the default line; and a risky or protected item's action, whole. They are four parts, each left out when the item has none of it, and a part may hold line breaks of its own:
    1. `ask`;
    2. the options line, every option of `options` in the item's order, enabled or not; a `chat` and a `notice` have none;
    3. the default line, for a `poll` and a `yesno` alone: `Default by {by}: {default}`, where `{by}` is `default.by_text` or, for want of it, the `deadline` as `{time}`; `Default: {default}` for a default with neither; `Deadline {time}` for a deadline with no default; and `No deadline. The session waits.` with neither a default nor a deadline;
    4. for an item with a `command`, `command.text` whole and, on a line of its own after it, `command.warning` where there is one. Any other risky or protected item states its action in its ask and its options.
  - A button's title is its key and label when the label fits in 20 characters, else its key alone. The recommended option's title ends in ` ★`, as in `1 File (2) only ★` and `1 ★`. A label that holds a line break, or whose title would pass the 24 characters the script takes (a key of two digits, a label of 20 characters and the star), gives the key alone.
  - An item that would not fit gets Later and Open only, and nothing is ever truncated. **An item fits** when its body, so composed, has 1 to 1,500 characters and no tab, which the script refuses, and the whole webhook body, as the compact JSON it is posted as, has at most 3,000 bytes of UTF-8, so that everything stays under about 3 KB as Home Assistant's notify data (§9.3). That is the one measure: nothing else of the notify data is counted. One that does not fit keeps its title and takes the single line `Open it in the app to read it whole.` as its body.
  - A Positron item sends an empty title, the body `Positron item`, and Later and Open (§13.13). So does the notice of an unreachable host (`pipe:host-<host>:<n>`, C11.8) whose host is a Positron-only host (C1.1), or all of whose items in the unread stream are Positron's: its ask names the host, which a Positron item's notification and the summary withhold (C1.6, C7.8).
- **Button kinds:** `answer` (an option), `reply` (text input), `read` (Mark read), `done` (Done for now), `later` and `open`. The order and the flags follow §9.3's table, which the table below fixes.
- **Later** carries an id with a fresh random nonce that is never stored, so that every identifier in every notification is unique, as Home Assistant advises. The answer automation drops it. Its id is `AINBOX:<tag>:later:<nonce>` and its title `Later`.
- **Open** has no id and is sent as Home Assistant's `URI` action. Its title is `Open` and its `uri` the body's `url`.
- **An answer button** is made for an enabled option alone (`enabled` true, C1.2): its id is `AINBOX:<tag>:<key>:<nonce>`. **Reply**, **Mark read** and **Done for now** carry the choices `reply`, `read` and `done`, and those titles. Every `answer`, `reply`, `read` and `done` button carries a nonce of its own (C7.5).

**Which buttons, in which order** (§9.3's table; CC-58). The first row that fits the item decides. `auth` and `destructive` are `false` except where a row says otherwise, and `placeholder` is `null`. "Options" are the enabled ones, and a recommended option counts as one only while it is enabled.

| The item | Buttons, in order |
|---|---|
| a Positron item; an item with `marks.needs_pane`; a `poll` or `yesno` with no enabled option, or with an enabled option whose key is not an option key (C0.5); an item whose title cannot name its host; an item that does not fit | Later, Open |
| a `notice` | Mark read, Open |
| a `chat` | Later, Reply with `auth` `true`, Done for now, Open |
| risky or protected, a `yesno` | Later, its second option, its first, Open: the refusal before the assent wherever the form lists its assent first, as a permission dialog, a review and a goal draft do; both answers `auth` and `destructive` `true` |
| risky or protected, a `poll` of up to 3 options | Later, the options in order, each `auth` and `destructive` `true`, then Open where a fourth place remains |
| risky or protected, a `poll` of 4 or more options | Later, Open |
| routine, with a recommended option, up to 3 options | the recommended option, the others in order, Open |
| routine, with a recommended option, 4 or more options | the recommended option, the first two of the others in the item's order, Open, which reaches the rest |
| routine, with no recommended option, up to 3 options | Later, the options in order, then Open where a fourth place remains |
| routine, with no recommended option, 4 or more options | Later, Open |

No `poll` and no `yesno` carries Reply. A card's Reply goes by R6's `text`, which takes only a device's own message (C8.8), and a steward's condition needs its letter first (§6.4); Open reaches both.

**A replacement** (C11.5) is a notify body with the item's `tag`, `group`, `url` and title, `level` `passive`, `"buttons": []`, and its line as the `body`. A Positron item's replacement keeps the empty title, and its line is the reason's text, or the winner's line, in the Positron form of C1.5 and C11.1, which quotes nothing of the asker; C1.6's "says only `Positron item`" is of the item's own notification. For any item, a line that would hold a tab or a line break, pass the body's 1,500 characters, or make the webhook body pass its 3,000 bytes, as it may from a default it quotes, is given in its Positron form, which quotes none, and as `Not sent` where it has no such form or that form would not fit either.

**The summary** (C7.8) is a notify body with the title `Agent inbox`, its line of C11.11 as the `body`, the summary's `tag` and `group` (C7.1), `url` `<origin>/stream` (C7.1), and the one button Open, whose `uri` is that link.

**What the fixed script checks**, before it calls `notify.mobile_app_<iphone>`; anything else is refused, and the refusal is reported (C7.4):

| Field | Rule |
|---|---|
| `v`, `op` | `1`; `notify` or `clear` |
| `title` | 0 to 100 characters, none in `\x00-\x1f\x7f` |
| `body` | 1 to 1,500 characters, none in `\x00-\x09\x0b-\x1f\x7f` (LF allowed) |
| `level` | `passive`, `active` or `time-sensitive` |
| `tag` | `^[0-9a-f]{16}$` |
| `group` | `^(?:[0-9a-f]{16}\|health)$` |
| `url`, and an `open` button's `uri` | `^https://inbox\.hera\.lan/(?:item/[0-9a-f]{16}\|stream)$` |
| `action_data` | exactly `{"tag": <tag>}` |
| `buttons` | 0 to 4 |
| a button's `kind` | `answer`, `reply`, `read`, `done`, `later`, `open` |
| a button's `id`, unless `open` | `^AINBOX:[0-9a-f]{16}:(?:[1-9][0-9]?\|[A-Z]\|reply\|read\|done\|later):[A-Za-z0-9_-]{22}$`, and its tag equals `tag` |
| a button's `title` | 1 to 24 characters, none in `\x00-\x1f\x7f` |
| `auth`, `destructive` | booleans; `placeholder` a string of up to 40 characters, or `null` |

The package holds production's origin, `https://inbox.hera.lan` (C0.7), as a literal in the link's pattern, and reads it from no secret and from no call (CC-85; the design of 2026-11-16, 10.1), so that the script refuses every other address, the native link of C7.1 among them, whatever a caller posts. When the origin changes, the literal changes with it and John pastes the package again. A gateway of another origin, or of none, is therefore not this package's caller: the development fleet's fake Home Assistant reads a link by its own configuration's origin (C4.6).

**How the script maps the body** onto the notify call:

| Body | Notify call |
|---|---|
| `title` | `title`, left out when empty |
| `body` | `message` |
| `level` | `data.push.interruption-level`, and `data.push.sound`: `default` for `active` and `time-sensitive`, `none` for `passive` |
| `tag`, `group`, `url`, `action_data` | `data.tag`, `data.group`, `data.url`, `data.action_data` |
| an `answer`, `read`, `done` or `later` button | `{action: id, title, authenticationRequired: auth, destructive}` |
| a `reply` button | the same, plus `behavior: textInput`, `textInputButtonTitle: Send`, `textInputPlaceholder: placeholder` |
| an `open` button | `{action: URI, title: Open, uri}` |
| `op: clear` | `message: clear_notification`, `data: {tag}` |

### 7.3 The answer intake: `POST /v1/ha/answer` (§12.7 H0 to H6, §14.2; CC-35, CC-36)

**In Home Assistant**, the automation triggers on `mobile_app_notification_action`. It keeps only events whose `action` matches the pattern without `later`:

```
^AINBOX:[0-9a-f]{16}:(?:[1-9][0-9]?|[A-Z]|reply|read|done):[A-Za-z0-9_-]{22}$
```

Then it calls `rest_command.agent_inbox_answer`. The call goes to `https://<hera's LAN address>:7443/v1/ha/answer`, with `verify_ssl` on against `ca.pem`, a 20 s timeout, and the header `X-Agent-Inbox-Secret: <the secret>` from Home Assistant's `secrets.yaml`. In `loopback` mode (C0.7; CC-82) Home Assistant calls `https://<origin's host>/v1/ha/answer`, verified against John's root, which its host must trust, and the call reaches the gateway through hera's nginx, as every other request does, which in production sees Home Assistant's machine as its own peer (C0.7; John's decision of 2026-11-18); the timeout and the header are the same, and the report's call (C7.4) goes to `/v1/ha/report` under the same name. The body:

```json
{"v": 1, "action": "AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg", "reply_text": null,
 "action_data": {"tag": "2805c8d5d9dfcc11"}, "user_id": "<the event context's user_id>",
 "source_device_id": "<the event's sourceDeviceID, or null>", "source_device_name": "<the event's sourceDeviceName, or null>"}
```

- **The secret** is 32 random bytes, base64url, made at setup. The gateway keeps only its SHA-256 and compares in constant time. What it keeps, as `ha_secret_sha256` (C7.6), is the SHA-256, in lowercase hex, of the header's value as it is sent, the 43 characters; it hashes the header of each call and compares the two digests. A call with no such header, or with more than one, is 401 `ha_secret`. The header's value is never written to a log, the audit or the store, whole or hashed: the log's line for a wrong one names the code and the listener alone (§12.9).
- **The source device fields** (CC-35). The gateway records `watch` only when `source_device_id` equals the Watch's id recorded at setup, and `iphone` otherwise. Home Assistant does not document these fields, so slice 2's tests settle what the event carries (§16.2). The Watch's id is `ha_watch_id` (C7.6), and an empty one means that no answer is recorded `watch`. `source_device_name` is read for nothing and kept nowhere.
- **The body's shape.** `v` is 1; `action` is a string; `user_id` is a string or `null`, and `null`, which an event fired by no user's device carries (the automation posts the event context's `user_id` as it stands), fails H3 as 403 `ha_user` and raises `ha-refused` as any other user does; `reply_text` and the two source fields are strings or `null`; `action_data` is an object or `null`. Anything else, a missing key among it, is 400 `malformed`. A `tag` in `action_data` that is not the action's own is judged at H4, after the user and the iPhone: 400 `ha_action`.

**At the gateway**, checks H0 to H6 run in order, then those of §12.7's checks 3, 5, 7 and 9 that the nonce's kind takes, listed after the order below, with the iPhone as the device for rate limits. A risky or protected answer needs a nonce issued for a `destructive` and `auth` button. A reply's `reply_text` is required, non-empty after sanitizing, and refused in a steward's answer grammar; it follows the item's Reply rule, a chat message's (C3.4), of at most 4,000 characters. No nonce of the choice `reply` is issued for a card (C7.2), so the one line of a Reply via `router-text` (CC-50) never meets a notification. The answer is not held.

**The order** (CC-59): H0's caps; a call that came through the WireGuard listener, 404 `not_found` (CC-1), and in `loopback` mode a call that a page in a browser on hera could have made, 404 `not_found` likewise (below; CC-82); H1, the header's secret; H2, the client's address (C0.7), which must be `ha_host` (C7.6); the body's shape; H3, `user_id` equal to `ha_user_id`; the iPhone, the device that `ha_iphone` names, which must be an active one (C7.7); H4, the action's form and, where `action_data` holds a `tag`, that tag the action's own, 400 `ha_action`, and then the tag an item's, 404 `unknown_tag`; H5, which consumes the nonce; H6; then the checks of the nonce's kind, the iPhone's rate last among them. A refusal before H5 sends nothing and consumes nothing. From H5 on the nonce is spent whatever follows, so each later refusal sends its line under the tag (C11.5), and the buttons of the notification that John tapped are gone with it (C7.5).

**What H2 stops** (CC-82; the design of 2026-11-16, 5.6). In `addresses` mode the client's address is the peer's, and where `ha_host` is another machine's, as in production, H2 cannot be passed from hera itself, since a local process connects from hera's own address. In `loopback` mode the client's address is the one read from the end of `X-Forwarded-For` (C0.7, CC-77), Home Assistant's as hera's nginx saw it, production having that one proxy, and a list that a client wrote never reads as `ha_host`, but for two clients: any process on hera is a loopback peer and can write the header, and, where `forwarders` names a further proxy in front, a process on that proxy's machine reaches hera's nginx as the proxy does, so that the entry it wrote before the proxy's address is read as the client (C0.7). H2 then stops the machines of the LAN other than hera and the forwarders, and no longer a process on hera or on a forwarder's machine; H1 still stops them all, since hera holds only the hash of Home Assistant's secret (C7.6).

**A page in a browser on hera** (CC-82). In `loopback` mode the listener is plain HTTP on 127.0.0.1, so a page open in any browser on hera reaches it with a cross-site simple request, a form's or a `no-cors` fetch's, which needs no preflight and never passes hera's nginx; and H1 counts each such call toward the breaker (C7.7). So in `loopback` mode the caps answer a call of `/v1/ha/*` 404 `not_found`, as CC-1's 404s are given, once its size and its address's rate have passed and before its body is read: before H1, with no strike, no `ha-refused`, no record in the audit and no line in the log, with no `notified`, and with nothing of health's `proxy` changed (C0.7), where the request has either of two marks:

- **It carries a `Sec-Fetch-Site` header**, whatever its value, in production and in development alike. A browser sets that header itself on every request it makes to a loopback address, as to any `https` one, and no page can change it or take it off; Home Assistant sends none, and neither does the development fleet's fake one.
- **In production, it carries no `X-Forwarded-For` header.** Home Assistant's calls always come through hera's nginx, which writes it (C0.7), and a page can add no such header to a simple cross-site request: with one, the browser first asks by a preflight, an `OPTIONS` that no route takes, answered 404 with nothing that allows it. The development gateway keeps the direct way in, by which `dev-fleet tap` and the fake's reports post (C4.6).

In `addresses` mode neither header is asked about: its listeners are TLS under the gateway's own CA, which no browser trusts. What the two marks do not stop: a process on hera, which writes what headers it likes, as H2's paragraph says, and whose calls H1 counts as before. A page served under a plain `http` name that its own resolver points at 127.0.0.1 carries neither mark; it is stopped before this step, by its `Host`, which is not the listener's own authority (C0.7).

**The checks by the nonce's kind** (CC-59), once H6 has passed, each in this order:
- **`answer`**: the answer call's (C3.3), without idempotency, the digest, `path` and `outbox`: the kill switch, the breaker and the copy's pause of the item's path; the session's pause and its host's reach; the item, 409 `already_answered` for one held, claimed or decided; its kind, its `needs_pane` mark and its steward's readiness; the choice, an enabled option; the rule for a risky answer; then the rate.
- **`reply`**: a message's to the item's chat (C3.4), taken with `as_command` `false` and `confirm` `null`, which a notification can give neither, on the route that carries it, the chat's own or the direct route for a reply under a message that the director does not hold (below): the kill switch, the breaker and the pause of that route's path; 422 `needs_pane` on the route `pane`; 409 `already_answered` while a held Chat on an item of its session is under way; 503 `host_unreachable` on the direct route; the text, 422 `empty_text`, `text_too_long` (`{n}` 4000), `confirm_command` for text whose first non-blank character is `!` or `/`, and to a steward `use_answer_bar` and `confirm_control`; then the rate. So a reply that would be typed as a command, or that is a steward's control, is never sent from a notification: the app confirms those.
- **`read` and `done`**: the app's own Mark read (C3.3) and Done for now (C3.4), with the kill switch and the breaker alone, and the item as those calls judge it, one held, claimed or decided 409 `already_answered`; no path's pause, no host's reach and no rate.

| Outcome | Status | Body | Replacement notification sent by the gateway |
|---|---|---|---|
| accepted | 202 | `{"status": "accepted", "answer_id": "<uuid>", "notified": false}` | none if it ends `recorded` or `applied`; otherwise the outcome's line, under the tag (C11.5) |
| the WireGuard listener, or no configuration for the notifier (CC-1); in `loopback` mode, a request that a page in a browser on hera could have made (above; CC-82) | 404 `not_found` | no `notified` | none |
| H1 secret | 401 `ha_secret` | `"notified": false` | none |
| H2 source host | 403 `ha_source` | `"notified": false` | none |
| the body's shape | 400 `malformed` | `"notified": false` | none |
| H3 user | 403 `ha_user` | `"notified": false` | none |
| the iPhone not an active device (C7.7) | 403 `ha_device` | `"notified": false` | none |
| H4 action unparsable, or the tag of `action_data` not the action's own | 400 `ha_action` | `"notified": false` | none |
| H4 unknown tag | 404 `unknown_tag` | `"notified": false` | none |
| H5 nonce unknown, for another item or choice, void, or expired | 409 `nonce_invalid`, `nonce_expired` | `"notified": true` | `Not sent`, and then the item's notification again where a card stood (H6, below) |
| H5 nonce used | 409 `nonce_used` | `"notified": true` | none: its first use sent whatever there was to say, and `true` keeps the automation from adding a line |
| H6 digest changed | 409 `item_changed` | `"notified": true` | `Not sent: the question changed`, and then the item's notification again where a card stood (H6, below) |
| already answered | 409 `already_answered` | `"notified": true` | `Not sent: already answered in the pane ({key})`, or the winner's line |
| writes paused | 503 | `"notified": true` | `Not sent: answers paused on hera` |
| risky without unlock | 422 `risky_needs_unlock` | `"notified": true` | `Not sent` |
| reply text empty, too long, a command's, or in a steward's grammar or one of its controls | 422 `empty_text`, `text_too_long`, `confirm_command`, `use_answer_bar`, `confirm_control` | `"notified": true` | `Not sent` |
| any other refusal of the kind's checks, and the iPhone's rate | its own status and code (C11.1), as 422 `needs_pane`, `not_answerable`, `steward_not_ready` and `invalid_choice`, 503 `target_paused` and `host_unreachable`, and 429 `device_rate` | `"notified": true` | `Not sent` |
| caps | 413, 429 | `"notified": false` | none |

- **The nonce's three codes.** `nonce_invalid` is a hash the store does not hold, one issued under another tag or for another choice, or one in the state `void`; `nonce_used` is one in the state `used`; `nonce_expired` is one still `unused` past its expiry.
- **Writes paused** is the kill switch, the breaker and the router copy's drift: 503 `writes_disabled`, `breaker_tripped` and `router_drift`.
- **H6** fails only in the moment between an item's change and the voiding of its nonces (C7.5), after which the same tap is `nonce_invalid`. The fresh notification of C7.8 then takes the place of either line. Behind the line of a tap refused `nonce_invalid`, `item_changed` or `nonce_expired`, where that line takes the place of a card whose buttons worked, one whose nonces were past their day among them, or drops one still queued, the gateway itself posts the item's notification again while the item is in the unread stream, `passive` and taking no place, so that the phone ends on buttons that work; such a tap is two counted posts. H6's refusal counts nothing toward the breaker's digest mismatches (§13.9): it is a race with the gateway's own voiding, and no sign of a forged answer.
- **What an accepted answer does**, by the nonce's kind, with `<via>` `iphone` or `watch` and `<answer_id>` the gateway's own UUID, which the 202 returns:
  - `answer` on a `qna:` card calls R1 (C8.2) with the op `answer`, `text` the option's key, `expected_label` the option's label as the item serves it, `message` `app:ha:<via>:<answer_id>` and the notification's `signature`. A permission dialog's one-time Yes and No go the same way (C8.8's `answer`).
  - `answer` on a steward question types `<q-id> <letter>` (C8.6), with no condition.
  - `answer` on an `ask:` item types the option's label by the direct route, under C8.12's checks.
  - `reply` is John's message in the item's chat, `from` `john`, `via` `ha`, its `message_id` the `<answer_id>`: on the route `discussion` by R2's submit with `event_id` `app:ha:<via>:<answer_id>` (C8.4), else by the direct route (C8.6). A notification names no message of the chat, so on the route `discussion` the gateway captures at acceptance its own newest agent message of the chat, as for a message whose body lacks `shown_message_id` (C3.4), and hands that over (C8.4). As for such a body, a message shown after a hold is never captured so: where it is the chat's newest agent message, the reply is captured as `other`, of the kind `none`, and held, since nothing says that it was typed after that message was shown, and the notification may have stood on the Lock Screen since before it. The limit is known and accepted: the nonce is bound to the display digest, which covers the ask and the binding (C5.1), so where the session has asked the same ask again under the same binding, the reply is handed over under the later asking (the coordinator's ruling of 2026-11-14, for John to confirm). A reply is judged at its acceptance as the app's message is (C3.4, CC-75): in a chat whose route is `discussion`, while the approved copy carries the handover, a reply whose capture is of the kind `not_directors` goes by the direct route, under that route's checks and with `binding` `null`, and nothing is submitted to R2. One condition is the notification's own: that newest message's `ask` must be the item's `ask`, which is what the notification showed and what its nonce is bound to; where the two differ, or the item has no ask, two that are both `null` being no match, the kind kept is `not_newest`, and the reply is handed over as `other` and held, as every other reply that names no question of the director's.
  - `read` is Mark read with the reason `read`, and `done` is Done for now. Neither types anything.
  - The item's `answer` (C1.2) is `by` `ha`, `device_id` `null`, the `via`, and `path` `watch` for the Watch and `notification` otherwise. Its receipt begins `accepted` and then moves as the receipt of an app's answer does once its hold has applied; C11.5 says which outcomes send a line. No accepted answer or reply stays on its way with nothing said: one whose hand-over fails is settled at once from its owner's record, `Not sent` with its item back in its run where nothing was typed and `Uncertain` where that cannot be known, and one that was accepted and never handed over, as by a stop, is `Not sent` within seconds while the gateway runs, and at its next start.

`notified` sits beside `error` in every refusal of the intake but CC-1's two 404s and CC-82's, which the listener gives before the body is read and which carry none, so that the automation reads them as `false`. When the call fails at transport, returns no status, returns 500 or more without `"notified": true`, or returns 400 to 499 with `"notified": false`, the automation sends one passive notification under the same tag, with no buttons (a 503 with `"notified": true` is the writes-paused row above: the gateway has already sent its own line, and the automation sends nothing; the table governs this paragraph, amended 2026-11-07):
- `Not sent: hera did not answer`, when there is no response or it is 500 or more without `"notified": true`;
- `Not sent: hera refused the answer`, for a 4xx with `"notified": false` (CC-35).

### 7.4 `POST /v1/ha/report` (§14.1)

The script reports a failure: the rate limit, a failed notify, or a call it refused. The body is `{"v": 1, "kind": "rate_limited" | "notify_failed" | "invalid_call", "detail": "<at most 300 characters>", "tag": "<tag or null>"}`, with the same secret header, and the answer is 200 `{"ok": true}`. The gateway raises `pipe:ha-limit:` or `pipe:ha-down:` notices from it (§8.1).

- **Its checks** are the intake's first ones, in its order (C7.3): H0, the listener, H1 with `ha_secret`, H2 with `ha_source`, then the body's shape, 400 `malformed`: `v` 1, `kind` one of the three, `detail` a string of at most 300 characters, `tag` a tag or `null`. A refusal of a report carries no `notified`. A report is taken while the iPhone is not active too (C7.7).
- **How each kind is read** (CC-60):
  - `rate_limited` raises `ha-limit` only when its `detail` names the rate limit, which is when it holds `rate limit`, compared without regard to case, as the companion app's line `Rate limit exceeded sending notification to …` does. Any other `rate_limited` is read as `notify_failed`: the package reports every warning of the companion app's notify module under that kind, for any device, so the kind alone says too little.
  - `notify_failed` raises `ha-down` (C7.9).
  - `invalid_call` raises nothing, but for one that names `url`. The gateway logs `ha.invalid_call` with the report's `tag` and, where the detail is `refused: ` followed by names joined by `, `, one line for each name, its `field` the name with its space made `_` (`title`, `button_2`), each one of the script's own: `call`, `v`, `tag`, `keys`, `op`, `title`, `body`, `level`, `group`, `url`, `action_data`, `buttons` and `button_<n>`, `<n>` 1 to 4. A detail in any other form, and the detail of every other kind, is logged by its length and SHA-256 alone, as §12.9 has every text. And when the report's `tag` is a notification's, that notification's `result` turns `failed` (C7.5). An `invalid_call` whose detail, in that form, names `url` among its fields is read as `notify_failed` as well, and raises `ha-down` (C7.9): the link's is the one field whose rule is configuration, the literal that the pasted package holds against `gateway.toml`'s `origin` (C7.1; CC-85), so a call refused for it is not one body out of shape but every notification refused while the two disagree, and `notifier.state` then reads `down` where it would have read `ok` with nothing reaching the phone. A detail that names any other field, or is in another form, raises nothing.
- **`ha-limit`** is one episode a UTC day: the first such report of the day opens it, its `{n}` the day's `sent_today` at that moment (C10.1), later ones that day change nothing, and midnight UTC, when the relay's count begins again, ends it. The ending settles the notice and does not clear it: it stays in the stream until John reads it, as an event's notice does. It changes nothing in what the gateway sends: the mode follows the gateway's own count (C7.8), since Local Push still delivers at home. A start with no configuration for the notifier settles an open episode at once, without waiting for midnight (C7.7).
- **`ha-refused`** (§8.1) is raised by a refusal `ha_secret`, `ha_source` or `ha_user` of either call, and by no other: one notice for the episode, which stays open while such refusals come and ends once 24 hours have passed without one. The ending settles the notice and does not clear it: the one sign of a forged call stays in the stream until John reads it, as an event's notice does, and the next such refusal opens a new episode. Its ask names the furthest check that a refusal of the episode failed, `secret` for H1, then `host` for H2, then `user` for H3, since each of these passed the checks before it; a later refusal at an earlier check changes nothing in it. A start with no configuration for the notifier settles an open episode at once, without waiting out its 24 hours (C7.7).
- **`ha-down`** is the one `ha-` notice whose condition clears: its notice is cleared when its condition ends (C7.9), with C1.5's `Running again {time}`.

### 7.5 Nonce rules (§18; CC-34, CC-36, CC-61)

- One nonce per `answer`, `reply`, `read` and `done` button: 128 random bits, base64url without padding.
- **Stored**: the SHA-256 (hex) of the 22-character string, with the item id, the tag, the choice, the button's kind, `auth` and `destructive`, the item's `display_digest` when sent, issued and expiry times (24 hours on), and the state: `unused`, `used` or `void`.
- **Consumed** by one conditional update, `… SET state='used' WHERE hash=? AND tag=? AND choice=? AND state='unused' AND expires_at>?`, which must change one row, before anything is sent. The update names the tag and the choice too, so a nonce offered under another tag or for another choice is left as it was and is `nonce_invalid`.
- **Voided**: every unused nonce of an item when it closes, as C7.9 defines a close, or its digest changes; those of a tag when a replacement goes out under it; all of them when the iPhone is revoked. Those of a tag are voided too when any other notify body is composed for it, a re-page's or a fresh notification's (C7.8), so that only the buttons of the newest body under a tag ever work. Those under the tag of a first notification are voided too when its queued row is dropped unposted for an item that has left the stream, or with the whole queue (C7.8), since a body of it that was posted and never recorded as accepted may be on the phone. The iPhone is the device that `ha_iphone` names (C7.7).
- Nonces never appear in a log. The audit keeps the hash.
- A nonce is issued when its body is composed for a post, never earlier, and a post that is tried again is composed again with new ones (C7.9), so no nonce is ever written to the store.

**The store's tables** (§12.2 item 3; CC-61), the last three web push's (the design of 2026-11-16, 10.3), which C7.10 uses. The times are Unix seconds, as the store's other times are.
- `ha_nonces`, one row for each nonce issued: `hash` (the primary key), `item_id`, `tag`, `choice` (an option key, `reply`, `read` or `done`), `kind`, `auth` and `destructive` (each 0 or 1), `display_digest`, `issued_at`, `expires_at` and `state`. A row is pruned 30 days after it expires, so that a late tap on it is `nonce_expired` or `nonce_used` for a month and `nonce_invalid` after.
- `notifications`, one row for each item that was notified or joined the summary, and one for the summary itself: `tag` (the primary key), `item_id` (`null` in the summary's row), `level`, `buttons` (a JSON array), `first_at`, `last_at`, `count`, `result`, `cleared_at` and `display_digest`. The seven from `level` to `cleared_at` are the item's Notified (C1.2), and each change to them is a change to the item (C1.1's `rev`); `display_digest` is the item's when a body was last composed for it.
  - `first_at` and `last_at` are when Home Assistant accepted the first and the latest notify body under the tag, and `count` how many it accepted; `level` and `buttons` are the latest's.
  - `result` is `sent` once a body with the item's own text is accepted; `replaced` once a replacement is (C11.5); `cleared`, with `cleared_at`, once a clear is, and also, with no clear sent, when the notifier turns on with another iPhone than the one the card went to (C7.8); `failed` when the script reported the body invalid (C7.4); and `summarized` for an item that joined the summary and has no notification of its own (C7.8), whose `level` is `null`, `buttons` `[]`, `count` 0, `first_at` the time it joined, and `last_at` and `cleared_at` `null`.
  - `result` is `pushed` for an item whose first card was accepted by a push device (C7.10) while Home Assistant had accepted none (the design of 2026-11-16, 10.3): the acceptance of a card by a push device makes the row where the tag has none, with `level` that card's, `buttons` `[]`, `count` 0, and `first_at` and `last_at` the time of that acceptance, and it leaves a row that exists exactly as it is, since the row is at once the item's Notified and Home Assistant's own state. Home Assistant's rules read a `pushed` row as they read no row: no body of its own stands under the tag, `count` being 0, nothing is withdrawn from it, and its own later acceptance makes the row `sent`.
- `push_subscriptions`, one row for each device whose browser has subscribed: `device_id` (the primary key), `endpoint` (the push service's address for that browser, a bearer address, which this column holds and nothing else does), `p256dh` (the browser's public key, a point on P-256, as bytes), `auth` (the browser's secret, 16 bytes), `created_at` (when it subscribed), `last_ok_at` (when the push service last accepted a message for it, `null` until one is), `state` (`ok`, `failing` or `expired`), and the device's own outage: `outage_open` (0 or 1), whether one is open; `failed_at`, the first failure of the run of failures that holds it open; and `ended_at`, when the last one ended, the two times `null` where there is none. The three are for a device what the gateway keeps of Home Assistant's outage (C7.8, C7.9), and `state` reads `failing` while `outage_open` is 1.
- `push_queue`, one row for each message still owed to a device: `id` (the primary key, in whose order a device's rows go), `device_id`, `tag`, `what` (`item`, `replacement`, `summary` or `test`), `level`, `line`, `wanted_at`, `attempts`, `next_at`, `first_failed_at`, `decision` and `counts`. Its columns from `tag` to `first_failed_at` are `ha_queue`'s, the queue of what is owed to Home Assistant (C7.9): the tag, what to send, the level that a card's place gave it, the code of a replacement's line of C11.5 with what that line takes, when it was wanted, the attempts made of it, when the next is due, and the first failure of its run of failures. `decision` is the number of the policy's decision that made the row, which the rows that one decision makes share, and `counts` (0 or 1) whether its acceptance is to count toward the day's count (C7.8).
- `push_cards`, one row for each tag under which a device was sent a card or took an item into its summary, and one for the device's own summary: `device_id` and `tag` (together the primary key), `item_id` (`null` in the summary's row), `level`, `first_at`, `last_at`, `count`, `result` (`sent`, `replaced` or `summarized`) and `closed_at`. The five from `level` to `result` are for that device what the same columns of `notifications` are for Home Assistant, and `closed_at` is when the item's close was dealt with on that device.
- No row of the three holds a word of an item. A `push_cards` row is pruned once the store no longer holds its item, as a `notifications` row is, the summary's row, which names none, staying; and every `push_queue` and `push_cards` row of a device that has no `push_subscriptions` row is pruned.

**Pattern vectors**, shared by the YAML and the gateway's tests:

| Identifier or link | Valid |
|---|---|
| `AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg` | yes |
| `AINBOX:2805c8d5d9dfcc11:A:IQ1fYFGJ1gIYLRsnaQhxhg` | yes |
| `AINBOX:2805c8d5d9dfcc11:reply:IQ1fYFGJ1gIYLRsnaQhxhg` | yes |
| `AINBOX:2805c8d5d9dfcc11:read:IQ1fYFGJ1gIYLRsnaQhxhg` | yes |
| `AINBOX:2805c8d5d9dfcc11:done:IQ1fYFGJ1gIYLRsnaQhxhg` | yes |
| `AINBOX:2805c8d5d9dfcc11:later:IQ1fYFGJ1gIYLRsnaQhxhg` | yes for the script; dropped by the automation |
| `AINBOX:2805C8D5D9DFCC11:1:IQ1fYFGJ1gIYLRsnaQhxhg` | no: uppercase tag |
| `AINBOX:2805c8d5d9dfcc11:yes:IQ1fYFGJ1gIYLRsnaQhxhg` | no: not a choice |
| `AINBOX:2805c8d5d9dfcc11:0:IQ1fYFGJ1gIYLRsnaQhxhg` | no: 0 is no key |
| `AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxh` | no: 21-character nonce |
| `AINBOX:2805c8d5d9dfcc11:1:IQ1fYFGJ1gIYLRsnaQhxhg:x` | no: extra field |
| `https://inbox.hera.lan/item/2805c8d5d9dfcc11` | yes: an item's page |
| `https://inbox.hera.lan/stream` | yes: the stream's page |
| `https://inbox.hera.lan/item/2805c8d5d9dfcc1` | no: 15 hex |
| `https://inbox.hera.lan/item/2805c8d5d9dfcc11?x=1` | no: query |
| `https://example.com/` | no: another site |
| `http://inbox.hera.lan/item/2805c8d5d9dfcc11` | no: an `http` link |
| `https://inbox.hera.lan.example.com/stream` | no: another host, which only begins as the origin's does |
| `https://inboxxhera.lan/stream` | no: the origin's dots are dots, and no other character |
| `https://inbox.vulcan.lan/stream` | no: production's origin until 2026-11-18 (C0.7), which the package takes no longer |
| `agentinbox://stream` | no: the native app's link (C7.1) |

### 7.6 What hera holds: `gateway.toml` and the webhook's address (§13.7, §14.1, §18; CC-62)

`gateway.toml` (§18) takes seven keys for Home Assistant, all at its top level:

| Key | Value |
|---|---|
| `ha_host` | Home Assistant's IPv4 address on the home LAN: the one source address that H2 takes. In `loopback` mode (C0.7; CC-82), Home Assistant's address as hera's nginx sees it, which in production is the address of Home Assistant's machine on the LAN as hera sees it (John's decision of 2026-11-18); where a further proxy stands in front, one that `forwarders` names, Home Assistant's address as that proxy sees it |
| `ha_secret_sha256` | the SHA-256 of Home Assistant's secret, 64 lowercase hex (C7.3) |
| `ha_user_id` | John's Home Assistant user id, the `user_id` of H3: 1 to 64 characters of `[A-Za-z0-9_-]` |
| `ha_watch_id` | the Watch's `sourceDeviceID` (CC-35): at most 64 characters, none of them a control; the empty string where no Watch is told apart |
| `ha_iphone` | John's iPhone, named in one of two ways (C7.7; CC-95): the device id (C0.5) that it has in the roster, the phone's own pairing, in the web mode its browser's; or the name of its pairing, as `agent-inbox pair --name` keeps one (C6.1), which names the active device that carries it, the one paired most recently where more than one does. A value in a device id's form is an id, and any other a name |
| `ha_webhook_pin` | optional: the SHA-256 of the SubjectPublicKeyInfo of Home Assistant's certificate, 64 lowercase hex, formed as the app's pin is (CC-2) |
| `ha_webhook_http` | optional, `true` or `false`, and `false` when absent: `true` says in so many words that the webhook is called over plain `http` |

- **The first five are the notifier's configuration, and it is whole or absent.** With none of the seven keys, the notifier is off: nothing is composed, queued or posted, no nonce is issued, `notifier.state` is `off` (C10.1), and `/v1/ha/*` answers 404 (CC-1). With all five, it is on while the iPhone they name is an active one (C7.7). With some of the five and not all, with one of the two options and not the five, or with a value out of its form, `gateway.toml` is refused at the start, by the key's name, as a key it does not list is: a half-written configuration never runs. A pairing's name in `ha_iphone` is held to what `agent-inbox pair --name` would keep of it (C6.1), so that it names every browser that `pair` can make and no other text: a value that would be kept as nothing visible, as more than 64 characters, or otherwise than it is written, one with a control character, a space at either end or two together, is refused so, by the key's name and the reason and without the value. This is Home Assistant's own state (CC-90): with web push configured the notifier may be on without it, by push alone (C7.10), nothing being composed, queued or posted for Home Assistant and no nonce issued, and `/v1/ha/*` answers as this section says either way.
- **The webhook's address** is no key of `gateway.toml`, since its id is a bearer secret (§13.12). In production it is the generic-password item of hera's login keychain whose service is `agent-inbox-ha-webhook`, read once at the start through `/usr/bin/security find-generic-password -s agent-inbox-ha-webhook -w`, as the tag key is read (§18). The development gateway reads the one line of the file `ha-webhook-url` in its state directory (C4.6). Its form is `http` or `https`, a host, an optional port, and the path `/api/webhook/<id>`, with `<id>` 16 to 128 characters of `[A-Za-z0-9_-]`, and nothing else: no user, no query and no fragment. The host is a name or an IPv4 address that the call can encode: at most 253 characters of letters, digits, `-` and `.`, beginning with a letter or a digit, in labels of 1 to 63 characters, so with no empty label and no final dot; and one whose last label is all digits must be an IPv4 address in full, four numbers of 0 to 255 with no leading zero. With the five keys present, an address that cannot be read or is out of that form stops the start. It is never written to a log or the audit (§12.9).
- **hera holds neither the secret nor any token of Home Assistant's**: the secret's hash and John's user id authenticate what comes in, and the address is all that goes out.
- **How the call travels** (CC-62). The gateway posts with one attempt's whole time capped at 10 s, follows no redirect, and takes any 2xx as accepted.
  - Over `https` with `ha_webhook_pin`, it reads the server's certificate once the TLS handshake is done and before it writes the request, and goes on only when the SHA-256 of that certificate's SubjectPublicKeyInfo is the pin, so that the webhook's id, which is in the request's path, never reaches a server whose key is not the pinned one. It checks nothing else of the certificate: no chain, name or date, as the app pins hera's leaf (CC-2). A pin of the whole certificate, which is what aiohttp's own `fingerprint` checks, is not this pin.
  - Over `https` without a pin, it verifies the certificate, for the address's host name, against the certificate authorities that Python's default context loads on hera (`ssl.create_default_context()`), which are not the login keychain's: a Home Assistant whose certificate comes from a private authority takes the pin.
  - Over `http`, it posts only when `ha_webhook_http` is `true` and the address's host is an IPv4 address in 10/8, 172.16/12 or 192.168/16, or for the development gateway in 127/8 (C4.6). The webhook's id and every nonce then cross the LAN in the clear, which the gateway's README says where John chooses it.
  - An `http` address without `ha_webhook_http` `true`, with a pin, or to any other host, and an `https` address with `ha_webhook_http` `true`, each stop the start.
- **Web push's two secrets of its own**, the VAPID key and each subscription's endpoint, are C7.10's.

### 7.7 The pseudo device `ha` and the iPhone (§12.7, §12.9, §13.8, §13.9; CC-63)

An answer from a notification is John's, given through Home Assistant with no key of the app's. The gateway records it under the pseudo device `ha` (C0.5), never under an enrolled device, so that no device's journal check (C2.4, §12.9) meets an answer it did not sign.

- **The iPhone** is the device that `ha_iphone` names. The notifier works only while that device is `active`; its platform is not asked, in development or in production (CC-86; the design of 2026-11-16, 5.6 row 13). In the web mode it is the pairing of the phone's browser, the one a notification's link opens (C7.1). The key names it by its device id or by its pairing's name (C7.6; CC-95). Under a name the iPhone is the active device of the roster that carries the name, compared exactly with the name as the roster keeps it (C6.5) and read at each use, by the notifier, the intake, health and the terminal alike; and where more than one active device carries it, the one that was paired most recently, by its `paired_at` (C6.5) read to the second, and of two equal to the second the one whose device id is the greater, so that the choice is the same at every reading. So a browser paired again under the name (C6.1) is the iPhone from its confirmation, with no change of `gateway.toml` and no restart, whether or not the older entry is ever revoked, and nothing is off for there being two. Where no active device carries the name there is no iPhone, and Home Assistant's path is off exactly as with a device that is not active. What a name chose is logged, `notifier.phone_chosen`, with `count`, the active devices of the name, and `device`, the chosen one's id, and no name, once for a start and once for each change of what is chosen. Where no active device carries the name the line reads `count` 0 and `device` `null`, at a start and at a change to none: a name mistyped, or written in another case, is a name all the same, and the line is what says why Home Assistant's path is off. While it is anything else, pending, revoked or unknown to the roster, the notifier is off as it is with no configuration (C7.6), with one difference: `/v1/ha/*` is still served, the intake refuses each answer 403 `ha_device` after H3 (C7.3), and a report is still taken (C7.4). This is Home Assistant's own state (CC-90): with web push configured the notifier may be on without it, by push alone (C7.10), and what this section says of the notifier being off is then said of Home Assistant's path, `/v1/ha/*` answering as this section says either way.
- **Its revocation** (C3.6) voids every unused nonce in the transaction that revokes it and drops what the queue holds (C7.9). While the notifier is off, an open `ha-down` notice is cleared at the gateway's next step once no failed report is inside its ten minutes: nothing is down while nothing is sent. A start that finds no configuration for the notifier (C7.6), after which no step runs, does at once what the steps would have done in time: it clears an open `ha-down` notice, whatever the age of its report, settles an open `ha-refused` and an open `ha-limit` episode, their notices left for John to read (C7.4), and drops what the queue holds, as a turning on does (C7.8). The cards already on that phone keep their buttons, and each tap of one is refused `ha_device`. An answer accepted before the revocation takes its outcome. A new iPhone is named by `ha_iphone` and a restart where the key holds an id, and by a pairing under the name, with neither, where it holds a name (CC-95); the nonces issued before stay void. No other device's revocation touches a nonce: under a name that is every device but the one that is the iPhone then, and so the older of two active devices of the name. Under a name the queue goes by what the revocation leaves, the same name being the same phone (C7.8). Where the newer of two is revoked, it was the iPhone: every unused nonce is voided, the older is the iPhone from then, and the queue is kept as it stands, each body composed again at its attempt, so that a notification or a withdrawal that waited in it is still made; the cards whose buttons were voided are posted again (C7.8). Where the last active device of the name is revoked, the queue is dropped as a turning on drops it (C7.8), each row a `dropped` record: a withdrawal that was queued and not yet made has its close given back, and is made at the turning on that finds an iPhone of the name again; a first notification that was still queued goes with the rest, as what was wanted before a turning on does. Under a device's id the queue is dropped as it stands, as it was.
- **The answers table** keeps the answer under (`ha`, `<answer_id>`), the gateway's own UUID, with no signature and with the nonce's hash, the user id and the via in what it keeps of the call. **The holds table** takes no row for it, since the answer is not held (§6.6). CC-18's replay does not arise: a nonce works once, and every accepted call makes a new `answer_id`.
- **The rate.** An `answer` and a `reply` are typed operations of the iPhone: they spend the buckets of the device that `ha_iphone` names, with the answers it gives in the app (§13.9), a risky answer its risky bucket too, and a spent bucket refuses 429 `device_rate`. `read` and `done` spend nothing. An answer and a reply count in the breaker's totals as any typed operation does, and three refusals `ha_secret` or `ha_source` of `/v1/ha/answer` within 10 minutes trip the breaker, with the cause `ha-refused`; a refused report raises `ha-refused` (C7.4) and counts nothing toward it (§13.9).
- **The audit** (§12.9) writes one record for each call that carried the right secret, taken or refused: `op` `ha-answer`, `device_id` `ha`, the `answer_id` (`null` for a refusal), and in its body `iphone`, the device id that `ha_iphone` names (where the key holds a pairing's name, the id of the device that was the iPhone at the call's device check, `null` for a call refused before that check or by it, and never the name, which is text), with `tag`, `choice`, `nonce_sha256`, `ha_user_id`, `via` and `verdict`, which is `accepted` or the refusal's code. Each of those fields but the verdict is `null` where the call was refused before the check that reads it, as all are for a refusal `ha_source` or `malformed`; the `via` is read with the action, at H4; and `ha_user_id` is recorded only when the offered `user_id` has C7.6's form, else `null`, so that the record holds no text. The summary a device reads in sync (C2.4) therefore carries `device_id` `ha`, which is no device's own. A call with a wrong secret is logged and raises `ha-refused` (C7.4), and is not audited. Each body that the webhook accepts, and each that is dropped unposted (C7.9), is a record `ha-notify`, with the tag, what it was (`item`, `replacement`, `summary` or `clear`), the level, the nonces' hashes and the result, `sent` or `dropped`; a post that is tried again is not a record of its own. Each report is a record `ha-report`, with its kind and tag. No record holds a nonce, the secret, the webhook's address or any text.
- **`app:ha:` rows** (§12.9). A router row whose `reply` is `app:ha:<via>:<answer_id>` (C8.1) is the gateway's own when its store holds the answer (`ha`, `<answer_id>`) to that row's question; any other raises `answer-unsigned` (C11.8), its `{name}` `iPhone` or `Watch` by the via.

### 7.8 The policy: which items notify, and when (§9.1, §9.2; CC-57, CC-64)

**Which.** An item notifies only while it is in the unread stream (`stream` not `null`), and by these fields alone:

| The item | Level |
|---|---|
| `time_sensitive.value` `true` | `time-sensitive` |
| else `blocking.value` `true`, a `poll`, a `yesno` or a `chat` | `active` for the first of its group's window, `passive` for the rest |
| any other | never sent |

The notice of a carrier's own outage, `ha-down` for Home Assistant and `push-down` for web push (C7.9), is never queued for that carrier, which cannot carry word of its own failure; where the other carrier is on it carries it, and with one carrier the notice is sent nowhere. So `ha-down` reaches a device that holds a push subscription, as a push, and `push-down` reaches Home Assistant while it is on. The other three `ha-` notices are sent, as any health notice. An item imported at the gateway's first start never notifies (§12.11). An item notifies once, and a chat once for each declaration that makes it notify (C8.12): one that comes back into the stream, after Mark read's 4 hours, an Undo or a refusal, gets nothing more, and the one recorded return is the steward's re-page below.

**What sets the two fields** (C1.2). `blocking.value` is `true` on a native modal's card, on a steward question that an Items row or its record says blocks (C8.11), and on an `ask:` item or a chat that a declaration says blocks (C8.12). `time_sensitive.value` is `true` on the gateway's own notices, on a steward question whose record states it, and on a declared item within C8.12's cap. So a `chat` notifies only while a declaration has made it blocking or time-sensitive, and until a session runs `inbox-declare` and a steward has read S1, the items that notify are the blocking polls and yes/nos, a steward's questions among them, and the time-sensitive notices. A `chat`'s rows, here and in C7.2, are built and tested all the same (C4.6).

**At a start, and when the notifier turns on** (CC-64). The moment from which an item's 20 s run, and that it is held back for presence, are kept in the store, beside the queue and outside the item as it is served, so a restart loses neither: an item whose time passed while the gateway was stopped falls due at the start. A pending debounce or presence hold is no row of the queue (C7.9) and counts nothing toward `ha-unsent`. The notifier turns on at the moment it is on (C7.6, C7.7) where it was off before, and the store keeps that moment: at a start that finds the configuration whole and the iPhone active where the last run ended with the notifier off, or where the store has never had it on; and, while the gateway runs, when the device that `ha_iphone` names becomes active; and a start that finds `ha_iphone` naming another device than the one the notifier was last on with, which the store keeps, is a turning on too. One change of device is none (CC-95): where `ha_iphone` holds a pairing's name and the iPhone moves from one device of that name to another while the notifier is on, a newer pairing confirmed beside the older or the newer of two revoked (C7.7), Home Assistant reached that phone before and reaches it after. Nothing that waits is settled, and the queue is kept, by the step and by the revocation alike (C7.7): what waited in it, a first notification or a withdrawal among them, goes as it would have. The store's device follows, at a step or at a start, a start taking up the queues as after any stop. A pairing beside the older leaves the cards and their buttons as they are. The revocation of the newer of two voids every button, as any revocation of the iPhone does, and each card whose buttons carry a nonce, for an item still in the stream, is then posted again, `passive` and taking no place, with buttons that work. The items then in the unread stream whose `notified` is `null` never notify, the open health notices among them, as the first start's items do not (§12.11): only an item that the store first holds in the stream, as one that notifies, after that moment falls due. So turning the notifier on, weeks after the gateway's first start, posts nothing for what was already waiting. The turning on settles, in one transaction, whatever else the time off left to be acted on: what the queue holds is dropped unposted, each row a `dropped` record (C7.7); each steward's mark is taken as it stands, so that one that turned meanwhile is no re-page; a summary that was owed and the windows are forgotten; and an answer or a reply given from a card before it, whose outcome had no line queued yet, sends none. The cards that stand go by the iPhone. On the one the notifier was last on with they stand: each is withdrawn when its item closes, one that closed meanwhile at the first step, and refreshed when its item changes, as it would have been; a withdrawal that the dropped queue held is made again at the first step; and a card that the dropped queue left with no button that works, for an item still in the stream, is posted again, `passive` and taking no place. On another iPhone, which never had them, each standing row is ended with no body sent, its `result` `cleared` (C7.5), and every unused nonce is voided. One other device is the same phone (the design of 2026-11-16, 5.6 row 13): in the web mode the iPhone is the pairing of the phone's browser (C7.7), and where that pairing, a `web` device, was revoked and `ha_iphone` then names a `web` device of the same name, the phone's browser paired again (C6.1), the cards are on that phone still. Their rows stand as on the iPhone the notifier was last on with: each is withdrawn when its item closes, and each whose buttons the revocation voided (C7.7), for an item still in the stream, is posted again, `passive` and taking no place, with buttons that work. A device named before that is not revoked, another name, and a native pairing on either side are another iPhone, as above. This holds where the notifier was off between the two pairings: where a device held a push subscription at the revocation, the revocation was itself a turning on, by push alone (below), and ended the cards. Where `ha_iphone` holds a pairing's name, the same name is the same phone (CC-95), and that takes this rule's place: the device the notifier was last on with carried the name, and the one it is on with now carries it, whatever the platform of either and whatever became of the earlier one. So it is at the turning on that follows a time with no active device of the name, the last one revoked and a browser paired under the name after it. It holds across a time by push alone as well. What the turning on by push alone ended of the phone's cards is kept (`meta.ha_phone_cards`: the name, the moment, and each ended row's tag with the `result` it had), while the notifier is on by push alone or off and through a restart; and the turning on that finds an iPhone of that name again gives each row back as it stood, `sent` or `replaced` with no clear standing, unless something has written the row since. The cards then go as on the iPhone the notifier was last on with: each whose buttons were voided, for an item still in the stream, is posted again, `passive` and taking no place, with buttons that work, and each whose item closed at that turning on or after it, while nothing could reach the phone, is withdrawn at the first step, by its line and its clear (C7.9), a close dealt with before it staying dealt with. So a question whose card stood on the phone has a card that works once a pairing of the name is the iPhone again, and the card of one that closed meanwhile is withdrawn, also where its withdrawal was queued and not yet made when the last pairing of the name was revoked (C7.7). Two things are not made good, by the one rule of every turning on, which posts nothing for what was already waiting: an item that first fell due while nothing reached the phone is not posted to it; and neither is one that was still inside its 20 s, or whose first notification was still queued and not accepted, at the turning on that took the path off or brought it back. Under another name, or under a device's id, what was kept is forgotten and nothing is sent: those cards were never that phone's.

**The notifier is on while any carrier is on** (CC-90; the design of 2026-11-16, 10.3, "The principle" and "Turning on"): Home Assistant, by C7.6 and C7.7, or web push, while a device holds a push subscription which has not expired (C7.10). The device that the notifier is on with, which the store keeps, is the one that `ha_iphone` names while Home Assistant is a carrier, and the word `push`, which is no device's id, while web push is alone. A change between them is a turning on, under the one rule above: what is then in the unread stream never notifies, and the word `push` being another device than any iPhone, the cards that stood on the phone are ended as on another iPhone, each row `cleared` with no body sent, since with push alone Home Assistant sends that phone no line; where `ha_iphone` holds a pairing's name, what is ended so is kept for the phone's return under that name (above). So the first subscription, where no carrier was on, turns the notifier on; the revocation of the iPhone while a device holds a subscription, where it leaves no iPhone (C7.7), and an iPhone made active beside a subscription, are each a turning on; and the end of the last subscription, with Home Assistant not on, turns the notifier off. A device that subscribes or whose subscription ends while Home Assistant is a carrier changes nothing of it. Every turning on drops what the push devices' queues hold too, unsent, and forgets the summaries they were owed (`meta.push_summary_owed`); the cards that stand on the devices keep their rows (C7.5), and each is withdrawn when its item closes (C7.9). No close is lost with a queue: where a device's replacement is dropped so, the withdrawal never made, its row's `closed_at` is `null` again, and the first step after the turning on queues that device its line anew, as Home Assistant's dropped withdrawal is made again.

**When.** The numbers are §9.2's:

| Rule | Number |
|---|---|
| The debounce: an item's notification falls due this long after the store first holds it in the unread stream as one that notifies; one that has left the stream by then sends nothing | 20 s |
| Presence: a blocking item is held back while John is at its session (a viewer of agent-deck's active within this time) or at the app (CC-16's rule, any device); it falls due when presence lapses with the item still open. A time-sensitive item is never held back | 60 s |
| The window: for each `group`, it opens at the moment a blocking item's notification falls due, for a notification of its own, while none is open for the group, and lasts 180 s from that moment | 180 s |
| A window's places: a blocking item that is to get a notification of its own takes the next place of its group's window at the moment it falls due, not when its post is accepted, and keeps that place's level at every attempt: the first `active`, the second to the fifth `passive`. An item that falls due when the five are taken, or the one in the mode `summaries`, joins the summary. Items that fall due at the same moment take places in the order of their `since`, ties by id. A place whose post is dropped unposted is not given again. An item that joins the summary for an outage or in the mode `health_only` takes no place and opens no window, and neither does a time-sensitive item | 5 |
| A return: after an outage ends, the items it concerned still join the summary for this long | 180 s |
| The steward's re-page: when `marks.still_open` turns `true` on an open item that has had a notification of its own from any carrier (its `notified.result` other than `summarized`), that notification is sent again under its tag, with new nonces, at the level its place gives. A re-page takes a place as an arrival does, with no debounce and no hold for presence, and opens a window where none is open; with no place left, in the mode `health_only`, and during an outage that concerns the item, it is not sent and the card stands | 4 hours, the steward's own |
| The day: `sent_today` counts each notify body that Home Assistant accepts, an item's, a replacement, a summary alike, and no clear; it begins again at midnight UTC. While Home Assistant is a carrier the count is of the bodies it accepts and of nothing that a push device accepts, since it is kept for the relay's limit. While web push is alone (C7.10) it takes each decision once, at its first acceptance by any device, the rows of one decision sharing its number (**The carriers**, below); the two thresholds below are the same | 500 a day is the relay's limit |
| The mode `summaries`: a window holds one notification of its own, and every later item of it joins the summary at once | from 300 |
| The mode `health_only`: no blocking item gets a notification of its own or a re-page; each joins the summary, which is posted at most once in 3,600 s. Time-sensitive items go on | from 450 |

**The summary** (§9.2; CC-57) stands for the blocking items that get no notification of their own. An item joins it when its notification falls due:
- in a window whose five places are taken, or its one in the mode `summaries`;
- in the mode `health_only`;
- during an outage that concerns it, or within the 180 s after that outage ends. The outages are the carriers', Home Assistant's from the opening of an `ha-down` episode by unaccepted posts until a post is accepted or nothing is left queued (C7.9), and at a start that finds notifications unsent, and a push device's own (C7.9); a host's, while the host's `reachable` is `false` (C10.1's `hosts[]`); and the scanner's, while a `scanner-silent` episode is open (C11.8). An outage concerns: the carriers', every item, and only while every carrier that is on, Home Assistant and each device that holds a push subscription, is in its outage or within 180 s of its return, which with one carrier is the rule as it was, Home Assistant's outage concerning every item; a host's, the items whose `asker.host` is that host; the scanner's, every item but a steward question (`stq:`), which the gateway reads from the steward's own files. So the items found when a host returns, when the scanner resumes or when Home Assistant is back arrive as one summary. What a carrier's outage does while another delivers is **The carriers'**, below.

The three are tried in the order mode, outage, window: an item that joins for the mode or for an outage takes no place.

An item that joins has its `notified` set with the result `summarized` (C7.5) and never gets a notification of its own for that arrival. The summary's body (C7.2) is `{n} blocking items from {host}` when all its items are on one host and none of them is Positron's, and `{n} blocking items` otherwise, with `1 blocking item` in place of `{n} blocking items` for one (C11.11); `{n}` counts the items that joined it and are still in the unread stream. The summary names a host only when none of its items is Positron's, whose own notifications withhold it (C1.6). It is posted when an item joins it, under its one tag, so each post replaces the last: `active` when the last accepted summary is 180 s old or more, or none stands, else `passive`. In the mode `health_only` a join within 3,600 s of the last accepted summary posts nothing at once: one summary is posted when the 3,600 s end, if an item that joined meanwhile is still in the stream. When none of its items is left in the stream, the gateway sends a clear for its tag. A time-sensitive item never joins it.

**The carriers** (CC-90; the design of 2026-11-16, 10.3). The policy decides once for an item that a notification is due, of what kind and at what level, and each carrier that is on delivers that decision by itself: Home Assistant, and each device that holds a push subscription which has not expired (C7.10). Every rule above is the policy's, kept once for all carriers; what stands under a tag each carrier keeps for itself, Home Assistant in the tag's `notifications` row and a push device in its own row of `push_cards` (C7.5).
- **A due item's card** is queued for each carrier that is on, at the level of the one place that the item took.
- **A join by the decision**, for the mode, a full window or an outage that concerns the item, writes the item's `notified` as before, and gives each push device a row `summarized` under the item's tag and a summary of its own, under the summary's one tag. A device's summary is a push whose `kind` is `summary` (C7.10), with the summary's title and its line (C11.11): it counts that device's joined items, those that its own `summarized` rows name and that are still in the unread stream, and names a host by the summary's rule over them; a queued one that counts none is dropped unsent. Its row of `push_cards` under the summary's tag, whose `item_id` is `null`, says when that device last accepted one, and the summary's two times are kept by it for that device alone: the summary is `passive` while the device accepted its last under 180 s ago and `active` otherwise, and in the mode `health_only` a join within 3,600 s of the last that the device accepted queues nothing for it, one summary being owed to that device from the first such join and queued when its 3,600 s end, if an item that joined meanwhile is still in the stream (`meta.push_summary_owed`, the devices owed one, each with the time of that join). The summaries that one step queues so, when their 3,600 s end, are one decision of their own (**One decision, one number**, below): with web push alone it counts toward the day once, as Home Assistant's owed summary counts as the body it is. A device's summary is never cleared, since a clear would be a push that shows nothing: one whose items are all gone stands as it was. A device whose own card of the item stands, its row under the item's tag reading `sent` or `replaced`, as where a chat that a declaration makes notify again (C8.12) joins while its first card is on the device, is left as it is: the row keeps its card, which is withdrawn when the item closes (C7.9), the item joins no summary of that device's, and the join's `decision` is taken only where a device joins.
- **A re-page** is decided once, where any carrier has given the item a card of its own, its `notified.result` being other than `summarized` or a push device's row under its tag reading `sent` or `replaced`, and takes its one place. It goes to each carrier whose own card stands: to Home Assistant where the item's `notified.result` is neither `summarized` nor `pushed` (C7.5), and to a push device whose own row under the tag reads `sent` or `replaced`. So a device that only joined its summary gets none. And the re-page takes its place only where a carrier's own card stands for it to follow: where none does, as where the one device that had the card has subscribed anew while the item's `notified.result` reads `pushed`, nothing is sent, no place is taken and no window opened.
- **A carrier's outage is its own** (the design of 2026-11-16, 10.3, "A carrier's outage does nothing to the other"). A carrier is out during its outage and for the 180 s after that outage ends, its return: Home Assistant by its own (C7.9), and a push device by the one kept with its subscription. A carrier that is out, while another delivers, takes no first card of a blocking item, a card that is not `time-sensitive` under a tag where that carrier has had no body accepted: the item joins that carrier's summary and no other's. For Home Assistant that is the item's `notified` written with the result `summarized` and its summary posted, as a join by the decision does it; for a push device, its own row `summarized` and its own summary. The item has taken its place all the same, and every carrier that is not out is queued its card at that place's level. Time-sensitive cards, re-pages and replacements stay queued for a carrier that is out, and so does the card of an item under whose tag that carrier has had a body accepted. Each carrier is judged by its own state alone, so that neither's outage is read for the other; and only while every carrier that is on is out does the outage concern the decision (**The summary**, above), the item then joining every carrier's summary and taking no place.
- **A device that subscribes while the notifier is on** begins with an empty queue and no card, and is sent nothing that fell due before: no card, no re-page of a card that it never had, and no summary of items that joined before it subscribed. An `ha-down` notice that was open before it subscribed is as a rule not sent to it either: the notice was passed over while no carrier was on to carry it, and is read again only once it changes or the gateway starts again; the page shows health all the same (C10.1).
- **One decision, one number.** What one decision queues for the push devices shares its `decision` (C7.5), the next of `meta.notify_decision`, which is taken only where a push device is queued for. While Home Assistant is a carrier the day's count is its own, as the table has it, and no acceptance by a push device counts.

With Home Assistant as the only carrier, every sentence of this section holds as it did, and nothing of web push is written.

**A changed item** (§9.2). When the `display_digest` of an open item differs from the one its `notifications` row holds while that row's `result` is `sent`, the gateway voids the item's nonces (C7.5) and posts a fresh notification under the same tag, composed from the item as it now stands, with new nonces: `passive`, counted, and at once, with no debounce, in every mode. So the buttons on the phone always match the text beside them. It goes only for an item whose standing notification carries a button with a nonce. The notifications of C7.2's first row, Later and Open alone, a Positron item's and one that does not fit among them, carry none, and such a card does not change with the item. A fresh notification takes no place and opens no window.

**In every mode** a replacement (C11.5), a clear, a changed item's fresh notification, the notification posted again behind a refused tap's line (C7.3) or at a turning on (above), and a time-sensitive item's own are posted: each either corrects a card already on the phone or is what the limit is kept for.

### 7.9 Sending, outages and withdrawal (§9.5, §9.7; CC-65)

- **The queue.** Whatever is to be posted waits in a queue that the store keeps, so that a restart loses none of it. A row holds no nonce and no text of an item: the tag, what to post (the item's own notification, with the place's level where it took one (C7.8); a replacement, by the code of its line of C11.5 and the keys, ids and times that line takes; the summary; or a clear), and when it was wanted. A value of a line that is an item's words, as the default that a reason quotes, is read from the item at each attempt. The body is composed, and its nonces issued, at each attempt (C7.5). Posts go one at a time, in the order wanted. A row is made when a post falls due, never before: an item still inside its debounce or held back for presence has none (C7.8). A row that is no longer wanted is dropped unposted: an item's own notification once the item has left the stream, and a replacement or a clear for a tag under which nothing was ever accepted.
- **Retries.** A post that is not accepted (C7.6) is tried again after 5, 10, 20 and 40 s, and then every 60 s, each wait running from the moment the attempt before it ended. An attempt that ends in an error of the gateway's own, in the making of its body or in the call, is one not accepted. A body that was accepted and whose record the store did not take is not posted again while the gateway runs: its record alone is tried again after the same waits, and nothing else is posted meanwhile.
- **`ha-down`** (§8.1, §9.5) is open while either holds: a post has gone unaccepted through 120 s since the first failure of its run of failures; or a report read as `notify_failed` (C7.4) came within the last 600 s. Its `{time}`, and `notifier.since`, is that first failure or that report's arrival, whichever opened it. `notifier.state` is `down` while it is open (C10.1). It clears when neither holds: the first ends by an accepted post, or when nothing is left queued, the rows that failed having been dropped unposted.
- **When unaccepted posts open it**, the queued first notifications of blocking items are dropped and their items join the summary (C7.8), whose own row is then what the queue tries again; replacements, clears and time-sensitive notifications stay queued as they are. So does the queued notification of an item under whose tag a body was ever accepted, a re-page's or a changed item's fresh one: it is neither dropped nor joined to the summary, and goes when Home Assistant is back. Such an item cannot join, since its `notified` is its card's, by which the card is withdrawn when the item closes; and where the item changed, or the notification has had an attempt, the nonces of the card on the phone are void already (C7.5), so that only that notification's own post gives the card buttons that work again. Home Assistant's return is the first post it accepts, or the moment the queue is left empty with none accepted.
- **`ha-unsent`** (§8.1). A start that finds rows other than clears in the queue, the notifier being on with the iPhone it was on with when the last run ended, raises it once, `{n}` their number, and treats the queued notifications of blocking items as an `ha-down` episode's opening does. Any other start raises none: while the notifier is off the queue is left as it is, and a turning on drops it (C7.8).
- **Withdrawal** (§9.7). When an item closes while a card of it may stand on the phone, its `notifications` row's `result` being `sent` or `replaced`, the gateway voids its nonces, posts the replacement of C11.5 for the way it closed, and then a clear for the tag. One case sends neither: an item closed by its own notification, by an answer from it that ended `recorded` or `applied`, by a reply from it whose message was sent, by its Mark read or by its Done for now, where nothing more is sent (§9.3); its nonces are voided all the same. An answer or a reply is the notification's own only when it was given from the body that stands, none having been accepted under the tag since, and no line was queued or sent for it: the close of an item whose answer was first said `Uncertain` or `Unconfirmed` and recorded later is withdrawn as any other is, that line replaced by the one that says how the item closed.
  - **A close.** An item closes when it leaves the unread stream into one of C1.4's states `answered`, `resolved_elsewhere`, `answered_on_discord`, `defaulted`, `policy`, `marked_read`, `done_for_now` or `cleared`, or into `refused` with its question gone, with its `reason` (C1.5). `held`, `sending` and `awaiting_confirmation` are not closes, though their `stream` is `null`: the card keeps its buttons, nothing is posted, and a tap meanwhile is 409 `already_answered` (C7.3). Nor is a state that keeps the item in its run, `open`, `uncertain`, `not_applied`, or `refused` while its question is open.
  - **Each carrier deals with a close itself** (CC-90; the design of 2026-11-16, 10.2 and 10.3), once, where its own card may stand. Home Assistant's is as written above: the line and then the clear, where the tag's `notifications` row reads `sent` or `replaced`, so that an item whose row reads `pushed` (C7.5), no body of Home Assistant's own having been accepted under its tag, is sent neither. A push device's (C7.10) is judged by its own row of `push_cards` under the item's tag (C7.5), at the step that finds the item closed and the row's `closed_at` `null`: `closed_at` is then that step's time, and where the row's `result` is `sent` or `replaced` the device is queued a replacement, a push whose `kind` is `replacement` under the item's tag, with the item's title and the line of C11.5 for the way it closed, `passive` and so silent. A push device's withdrawal is that line alone and never a clear, which would be a silent push: the card of an item resolved elsewhere stays on the device as a quiet line until John clears it, and its tap opens the item as it stands, found by its tag (CC-84). A device that only joined its summary, its row reading `summarized`, has that row stamped and is sent nothing; and one that subscribed after the card went, which has no row under the tag, is sent nothing. An item that comes back into the unread stream has `closed_at` set `null` in each device's row of it, so that its next close is dealt with as its first was. The replacements that one close queues for the push devices share one `decision`, as the rows of one decision do (C7.8).
- **An answer's outcome** (§9.3). An answer from a notification that ends any other way sends its line of C11.5 under the tag, with no clear after it, and the item returns to the stream where §4.7 says so.
- **The push carrier** (CC-91; the design of 2026-11-16, 10.2 and 10.3). Each device that holds a push subscription (C7.10) has a queue of its own, its rows of `push_queue` (C7.5), and the rules above are kept over those rows for that device alone: its messages go one at a time, in the order wanted, each made at its attempt, and a row that is no longer wanted is dropped unsent. Within one step a device's messages go on, one after another, until one is not accepted or, after an acceptance, the push devices' sending in that step has taken 10 s of the clock, one call's own bound (C7.10), counted from the moment their sending began and not from the step's, so that what Home Assistant's posts took of the step is not charged to them: what is still queued then stays due and goes at the next step, and every device has its turn in every step, so that a push service which accepts slowly holds a step, and with it the other carrier, no longer than one that does not answer. It holds cards, replacements, the device's summary and a test, and never a clear; and of replacements one a tag, a second for a tag whose first still waits adding none, since a device's line says only how the item closed, read at its attempt. One device's queue waits on no other's, and none on Home Assistant's. Neither carrier's outage is read for the other: Home Assistant's opens, joins and ends by its own queue alone, and a device's by its own; what an outage of either does to a due item's first card, and when the two together concern the decision, is C7.8's (**The carriers**).
  - **Retries.** A message that is not accepted (C7.10's Answers) keeps its place and is tried again after the same waits, 5, 10, 20 and 40 s and then every 60 s, each running from the moment the attempt before it ended, or after a 429's `Retry-After` where that is longer; nothing behind it in that device's queue goes meanwhile. An attempt that ends in an error of the gateway's own, in the making of its message or in the call, is one not accepted. So is a message that was accepted and whose record the store did not take: it is sent again after the wait, and under its tag it takes the place of the card that it made.
  - **A device's outage** is its own, kept with its subscription (`outage_open`, `failed_at` and `ended_at`; C7.5), by the same 120 s: it opens when the message whose turn it is has gone unaccepted through 120 s since the first failure of its run of failures, `failed_at` being that failure, and the subscription's `state` reads `failing` while it is open. At its opening the device's queued first cards of blocking items are dropped and their items, those still in the unread stream, join that device's summary (C7.8), whose own row is then what its queue tries again; a time-sensitive card, a replacement, and the card of an item under whose tag the device has had a message accepted stay queued as they are. It ends with the first message that the push service accepts for the device, or at the moment the device's queue is left empty with none accepted, the rows that failed having been dropped unsent; `ended_at` is that moment, from which the device's return runs its 180 s (C7.8).
  - **A start** makes every row of every device's queue due at once, and nothing else: it opens no outage of a device's and raises no notice, the push carrier having none of `ha-unsent`'s kind.
  - **`push-down`** (C11.8) is open while at least one device holds a subscription that has not expired and every one that does is in its outage. Its `{time}` is the latest of those outages' first failures. It clears when that holds no longer, as with the first message that a push service accepts, and `notifier.push.state` is `down` while it holds (C10.1).
  - **An expiry.** A 404 or a 410 ends the subscription (C7.10's Answers): its `state` reads `expired`, the device's rows of `push_queue` and `push_cards` are deleted in the transaction that says so, and nothing more is queued for it until its browser subscribes again.

### 7.10 Web push (CC-87 to CC-89, CC-91)

Web push is a second carrier of C7.8's decisions, beside Home Assistant: the gateway sends each to every paired browser that subscribes (the design of 2026-11-16, sections 10.2 and 10.3).

**Configuration, whole or absent** (CC-87). Web push is on while `gateway.toml` holds `push_contact` (C0.7). The VAPID key is then read once at the start: in production it is the generic-password item of hera's login keychain whose service is `agent-inbox-vapid-key`, read through `/usr/bin/security find-generic-password -s agent-inbox-vapid-key -w`, as the tag key and the webhook's address are read (C7.6); the development gateway reads the one line of the file `vapid-key` in its state directory, whose mode is 0600, a file that grants anything to the group or to others being refused. The key's form is 43 characters of base64url, the 32 bytes of a P-256 private key's scalar, and nothing else but one final line break; a second spelling of a scalar, with a padding bit set, is no key. With `push_contact` present, a key that cannot be read or is out of that form stops the start, by a sentence that never holds the key; without `push_contact` the key is never read. `agent-inbox vapid new` prints a new key, its one line on stdout, with a line on stderr that says where John stores it: it reads no `gateway.toml` and writes nothing. The key is never written to a log or the audit. The subscriptions stand under the key they were made with, since a push service takes a message for a subscription from that key alone: the store keeps the public key that they stand under (`meta.push_vapid_public`, the 87 characters that a browser reads as `vapid_public_key`), and a start under another key removes them all, whatever the `state` of each, in the one transaction that keeps the new key, each a `push-unsubscribe` with `why` `key` (The audit, below); and each browser, reading another `vapid_public_key` than the one it subscribed under, subscribes again at its next open. A start under the key that the store holds removes nothing and writes nothing, and one that finds no key kept keeps its own and removes nothing. A start that finds no `push_contact` clears an open `push-down` notice (C11.8), with C1.5's `Running again {time}`, as a start without Home Assistant's keys clears `ha-down` (C7.7): no push sender is then left to bring the notice up to its condition, and nothing is down while nothing is sent. The subscriptions stay in the store as they were, each with its own outage (C7.5), and nothing is sent to one or counted of one. What a return of `push_contact` does follows from that: where Home Assistant kept the notifier on meanwhile, the devices' queues stand too, and if every device's messages still go unaccepted the notice is raised again, as a new episode, at the first step; where the notifier was off meanwhile, web push having been its one carrier, the return is a turning on (C7.8), which drops those queues, and each device's outage ends with its queue left empty (C7.9).

**Encryption** (CC-88). Every push is one `aes128gcm` record of RFC 8291, made with a fresh P-256 key and a fresh 16-byte salt for each message from the subscription's `p256dh`, the browser's P-256 point in its 65 uncompressed bytes, and its `auth`, 16 bytes; the push service reads none of it. The plaintext is at most 3,993 bytes, what one record holds under a push service's 4,096 after 86 of header, 1 of delimiter and 16 of tag, and the payload's own bound is lower (below). W1 of C12 is its vector.

**The token** (CC-88). Every push says who sends it by RFC 8292's VAPID token, in the header `Authorization: vapid t=<jwt>, k=<public key>`: `k` is the VAPID key's public point, its 65 uncompressed bytes in 87 characters of base64url, the key a browser subscribes under, and `t` a JWT that the gateway signs with that key, with the `cryptography` library and no JWT library. The token is three parts of base64url without padding joined by `.`: the header `{"typ":"JWT","alg":"ES256"}`; the claims `{"aud":<audience>,"exp":<seconds>,"sub":<contact>}`, each of the two compact JSON with its keys in that order; and the signature, ECDSA on P-256 over SHA-256 of the first two parts joined by `.`, as `r || s`, 32 bytes each. `aud` is the endpoint's origin, `exp` the whole second of the token's making and 43,200 s, 12 hours of the 24 that the RFC allows, and `sub` is `push_contact`. One token is kept for each audience and sent again until 3,600 s, an hour, have passed since its making, or the clock has stepped back behind its making; another is made then, so no token is sent an hour or more after its making. What a push service learns from the token is `push_contact` and the public key. The signature is ECDSA's, made anew at each signing, so the token has no vector in C12: the tests verify it under the public key, as a push service does.

**Hosts** (CC-88). A push is sent to a push service's address and to no other: a subscription's endpoint is held to one form, and its host to a list, when the subscription is taken and again before every send. The form, whole: `https://`, a host, `/` and the rest, 2,048 characters at most. The host is at most 253 characters: labels of 1 to 63 characters of `[a-z0-9-]`, each beginning and ending with a letter or a digit, with a dot between each two. So it holds no user, no port, no capital, no final dot, no empty label, no bracket and nothing outside ASCII; a host in capitals is out of form and is not folded, since a browser gives an endpoint in lower case. The rest is printable ASCII, `0x21` to `0x7e`, without `#`: a path and, where the service has one, a query, with no fragment, no space and no control character. The list: the host is `fcm.googleapis.com` or `updates.push.services.mozilla.com` exactly, or it ends in `.push.apple.com` or `.notify.windows.com`, the dot included, so that a label stands before it. An endpoint out of form is `malformed`, and the list is not asked of it; one in form whose host is not listed is `push_host_refused` (C0.6). The development gateway also takes its fleet's fake push service, on loopback over `http`: `http://127.0.0.1:<port>/` and such a rest, the port 1 to 65535 written with no leading zero, a form that production refuses as `malformed`, and an `https` address of 127.0.0.1 is of no listed host in either. The gateway reads the form by patterns of its own and with no URL library, and takes an endpoint as it stands: nothing of it is decoded, folded or rewritten. The token's `aud` (above) is the endpoint's scheme and authority, the fake's with its port. The endpoint is a bearer address, so the rule writes no log and its refusal holds nothing of the address; what may be said of an endpoint is its host and its SHA-256, the lowercase hex of the SHA-256 of the UTF-8 of the whole address.

**The call** (CC-88; the design of 2026-11-16, 10.2). A push is one `POST` of the encrypted message to the subscription's endpoint, written into the request as it stands, byte for byte. The gateway sets six headers on it: `TTL: 86400`, the day for which the push service keeps a message that it cannot yet deliver; `Topic: <tag>`, the notification's tag (C7.1), so that the service keeps one undelivered message for an item, a later one under the tag taking the earlier one's place; `Urgency: high` for a notification whose level is `active` or `time-sensitive`, and `Urgency: low` for one that is `passive`; `Content-Encoding: aes128gcm` and `Content-Type: application/octet-stream`, the body being RFC 8291's; and `Authorization`, the token (above) for the endpoint's audience. Beside them are only those that the gateway's HTTP client writes on every request of its own accord, the host, the length and its own name among them. One call is one attempt, and its whole time is at most 10 s, from the connection to the response's headers; it goes through no proxy of hera's environment, and the response's body is not read. No redirect is followed: a 3xx is an answer as any other status is, and the address in its `Location` is never called, since no rule has passed it. 201 is the only acceptance. 404 and 410 say that the subscription is gone; every other status is an answer that is no acceptance, a 3xx among them, and so is no answer at all: the 10 s passing, a connection that fails, and a certificate that does not verify for the endpoint's host. A 429's `Retry-After` is read where it is whole seconds, digits and nothing else, and counts for 86,400 s at most; an HTTP date is not read, and the header on any other status is not read. The call writes no log.

**The payload** (CC-88; the design of 2026-11-16, 10.2). What a push encrypts is its payload: compact JSON in UTF-8, written as a webhook body is (C7.2), an object of nine keys in this order: `{"v": 1, "kind": <kind>, "tag": <tag>, "title": <string>, "body": <string>, "level": <level>, "path": <path>, "badge": <integer>, "at": <timestamp>}`. `kind` is one of four: `item`, an item's card; `replacement`, the line of an item that closed; `summary`, the summary; and `test`, the notification by which a browser shows that web push reaches it. `tag` is the notification's tag (C7.1); `level` is `passive`, `active` or `time-sensitive`, as C7.2's is; `path` is the page of the web client that a tap opens, `/item/<tag>` for a card and a replacement and `/stream` for a summary and a test, a path under the page's own origin; `badge` is C2.6's `badge` when the payload is made; and `at` is that moment (C0.3). `title` and `body` are the ones that the gateway composes for Home Assistant's notification of the same item, by the same rules and from the same lines (C7.2, C11.11): a card's are the item's title and its body, the line of an item that does not fit where Home Assistant's body would not hold it; a replacement's are the item's title and the line that says how it closed (C11.5), and its `level` is `passive`; a test's are the summary's title and C11.11's line for a test, `active`. A Positron item's card says only `Positron item`, under an empty title, and its replacement only how it closed, in the reason's Positron form (C1.6); so does the card of the notice of an unreachable host whose name is withheld (C7.2). A payload is at most 3,000 bytes as it is posted, the bound that the webhook's body has (C7.2): the title and the body were held to that bound in a body that holds more beside them, and a payload that would pass it all the same keeps its title and takes for its body the line of an item that does not fit, a replacement `Not sent` (C11.5). No payload carries a button, a nonce, an item's id or a link beyond `path`: a tap opens the page, which finds the item by its tag (CC-84). The payload is made at each attempt, as a webhook body is (C7.9), and no nonce is issued for it; a queued row holds none of it (C7.5).

**A close** (CC-90). When an item closes, each device whose own card of it stands is sent a `replacement` under the item's tag, and no device is ever sent a clear: C7.9's Withdrawal says which devices, and when.

**Push alone** (CC-90; the design of 2026-11-16, 10.3, "The principle"). With no key of Home Assistant's in `gateway.toml` (C7.6), or while the iPhone that `ha_iphone` names is not an active device, or the name it holds is that of no active device (C7.7), web push is a whole configuration: the notifier is on while a device holds a push subscription which has not expired, and every rule of C7.8 holds, the debounce and presence, the windows and their places, the summary, the modes and the re-page. An item's `notified.result` is then `pushed` where a device accepted its card, and `summarized` where it joined the summary (C7.5); the day's count is the decisions', each counted once (C7.8, The day), and the modes follow it; the device that the notifier is on with is the word `push` (C7.8); and `push-down`, web push then being the one carrier, is sent nowhere (C7.8). Nothing is composed, queued or posted for Home Assistant, and no nonce is issued. Health's `notifier.state`, `notifier.since` and `notifier.device` stay Home Assistant's own, `off`, `null` and `null`, beside `notifier.push`, while `notifier.sent_today` and `notifier.mode` are the day's (C10.1). A gateway whose `gateway.toml` holds `push_contact` and no key of Home Assistant's has its notifier all the same: `/v1/ha/*` answers 404 (C7.6), and its start does what C7.7 says of a start that finds no configuration of Home Assistant's, ending what an earlier run's left, whether or not web push is configured.

**Answers** (CC-91; the design of 2026-11-16, 10.2). What the push service answers to the call decides what becomes of the message, and of its subscription:

| The answer | What follows |
|---|---|
| 201 | accepted: the message leaves its device's queue, what stands under its tag on the device is written (C7.5), the subscription's `last_ok_at` is that moment, and an open outage of the device's ends (C7.9) |
| 404 or 410 | the subscription is gone: its `state` reads `expired`, the device's rows of `push_queue` and `push_cards` are deleted with that, and nothing more is queued for it (C7.9). One `push-unsubscribe` record with `why` `expired` says so (The audit, below). Its page subscribes again at its next open if the permission stands, by a `PUT` (The calls, below) |
| 429 | not accepted: tried again after the next of C7.9's waits, or after its `Retry-After` where that is longer |
| any other status, and no answer | not accepted: tried again after the next of C7.9's waits. A 400, a 401 and a 403 are among them, and every 3xx and every 5xx; no answer is the 10 s passing, a connection that fails and a certificate that does not verify (The call, above). After 120 s of them the device is in its outage (C7.9) |

An acceptance that arrives after its subscription was removed, replaced or revoked, the call having been away meanwhile, writes none of a 201's row: the gateway looks again in the transaction that would write it, and where the device no longer holds the subscription that was called, no card's row, no `pushed`, no count and no `last_ok_at` is written, the removal having taken the device's rows in a transaction of its own (C7.5).

A stored endpoint that is no longer one the gateway may call (Hosts, above), which is asked before every send, ends its subscription as a 410 does, and nothing is sent to it; its record's `host` is the host of an address that is in its form, and the empty string for one that is out of form, no part of which is known to be a host. An attempt that failed is no audit record, and neither is a message that was accepted.

What the log says of each: an attempt that was not accepted is one line, `push.post_failed`, with the device's id, the endpoint's host, what the message was (`item`, `replacement`, `summary` or `test`) and the status, or for want of a status the cause, `timeout`, `connect`, `tls` or `error`, with the error's class beside `error`; an expiry is one line, `push.expired`, with the device's id, the host and the status; and an endpoint that may not be called is one line, `push.endpoint_refused`, with the device's id alone. No line holds the endpoint, the token, either of the browser's keys or a word of the payload, and the host is written as the logging rule writes any word (The endpoint is a bearer address, below).

**The calls** (CC-89; the design of 2026-11-16, 10.2). A browser reads, changes and tries its own subscription by four calls. Each is signed with the device's `sig` key (C3.1, C4), in both listener modes, and each is of the signing device's subscription and of no other's.

- **`GET /v1/push`** returns the key that a browser subscribes under and the device's own state:

  ```json
  {"vapid_public_key": "<87 characters, the 65-byte point in base64url>",
   "subscription": {"host": "web.push.apple.com", "endpoint_sha256": "<64 hex>", "created_at": "<timestamp>",
                    "last_ok_at": "<timestamp or null>", "state": "ok"}}
  ```

  `vapid_public_key` is the VAPID key's public point (The token, above). `subscription` is `null` while the device has none; else `host` is its endpoint's host and `endpoint_sha256` its endpoint's SHA-256 (Hosts, above), `created_at` is when it subscribed and `last_ok_at` when the push service last accepted a message for it, `null` until one is, each a timestamp of C0.3. `state` has three values: `ok`; `failing`, while the device's own outage is open; and `expired`, once its push service has said that the subscription is gone (C7.5). While web push is not configured the call is 409 `push_off`.
- **`PUT /v1/push/subscription`** takes what the browser's `PushSubscription` gives:

  ```json
  {"endpoint": "https://web.push.apple.com/<opaque>", "p256dh": "<87 characters>", "auth": "<22 characters>",
   "write_id": "<a lowercase UUID v4>"}
  ```

  and returns 200 with `GET /v1/push`'s body. It makes the device's subscription, or replaces it. Its refusals, in this order: 400 `malformed`, for a body that is no object, a `write_id` out of C3.1's form or spent already (C3.1), an `endpoint` out of its form (Hosts, above), a `p256dh` that is not 87 characters of base64url without padding which hold a point on P-256 in its 65 uncompressed bytes, and an `auth` that is not 22 such characters which hold 16 bytes, each key read strictly, so that a second spelling of its bytes is no key; 409 `push_off`, while web push is not configured; 422 `push_host_refused`, for an endpoint in form whose host is not a listed one. So a body out of shape is told so whether web push is configured or not, and the host's list is asked only of a gateway that sends. A key that the body holds beyond the four is not read (CC-3), and no refusal of the call is recorded. **The same subscription put again changes nothing**: a call that names the endpoint and the two keys that the device's subscription holds, while its `state` is not `expired`, writes nothing, records nothing and answers as any other, since a page puts its subscription at each open. Any other call replaces the subscription in one transaction: the device's rows of `push_queue` and `push_cards` (C7.5) are deleted, being the earlier subscription's, and its row of `push_subscriptions` is written new, with `created_at` the time of the call, `last_ok_at` `null`, `state` `ok` and no outage; so a subscription that had expired is `ok` again once the browser puts it again. **A subscription is an active device's** (the design of 2026-11-16, 10.2 and 6.3). The call reads the device's state again in the transaction that writes, whatever its authentication found: a device revoked since, as by a revocation at the terminal that committed meanwhile (C3.6), is refused 403 `device_revoked` with nothing written and nothing recorded. And a row of `push_subscriptions` that stands for a device which is not `active`, however it came to, is no push device's: nothing is posted to it, `notifier.push.devices` does not count it (C10.1), and neither the notifier's being on (C7.8) nor `push-down` (C7.9) reads it. Wherever these sections say a device that holds a push subscription, an active device is meant.
- **`DELETE /v1/push/subscription?write_id=<uuid>`** removes the device's subscription, its rows of all three tables in one transaction, and returns 200 `{"subscription": null}`. It sends no body, so the removal's `write_id` (C3.1) is its query's, and a query that does not name it once and in its form, or that names one spent already (C3.1), is 400 `malformed`, its one refusal, which is not recorded. It answers the same where the device has no subscription, and while web push is not configured: a removal that names a new id of its own is never refused.
- **`POST /v1/push/test`** takes `{"write_id"}` (C3.1) and returns 202 `{"queued": true}`: one notification is queued for the device, the one by which its browser shows that web push reaches it. Its refusals, in this order: 400 `malformed`, for a body that is no object, names no `write_id` of C3.1's form, or names one spent already (C3.1); 409 `push_off`, while web push is not configured; 422 `no_subscription`, while the device holds no subscription or its own is `expired`; 429 `rate_limited`, its `{n}` and `retry_after_s` the whole seconds to wait, for a second test within a minute of one that was queued. A device is given one test a minute, counted for each device by itself and in the gateway's memory, so that a restart forgets the count. A refusal spends no minute, so a test that cannot be sent costs the device nothing. Any other key that the body holds is not read (CC-3). A test that is queued writes one audit record, `push-test` (The audit, below), in the transaction that queues its row; a refusal writes none. What is queued is one `test` row of the device's queue (C7.5), `active`, under the tag of the fixed id `push-test` (C7.1), one tag for every test and every device, of no decision (`decision` 0, `counts` 0). Its title is the summary's and its body C11.11's line for a test (The payload, above). It goes at the notifier's next step, in its turn in the device's queue (C7.9); the queue holds one `test` row, so a test asked for while one still waits adds none and answers the same. Its acceptance counts nothing toward the day (C7.8) and leaves no card's row (C7.5).

**The endpoint is a bearer address**: whoever holds it can send that browser a push. It is kept in the store, in `push_subscriptions.endpoint` (C7.5), and is never logged; no response and no refusal of these calls holds it, nor either of the browser's two keys. What is said of it is its host and its SHA-256 (Hosts, above): `subscription`, an audit record and a log line hold the two. A log line holds the hash as it stands, the 64 characters that the record and the response hold, so that the three name a subscription by one text: the gateway's logs hold ids and hashes (the design of 2026-11-07, section 12.9), and its logging rule writes as it stands a SHA-256 that the gateway made itself and hands to it declared as one, and by that declaration alone, since 64 characters of hex that a session or a device said are a text like any other. The host is a word of the endpoint's, and a log line holds it as that rule writes any word: as it stands where it is a code, a lowercase letter and at most 39 more characters of lowercase letters, digits, `.`, `-` and `_`, as `web.push.apple.com` and `fcm.googleapis.com` are; and by its length and SHA-256 otherwise, as a host of more than 40 characters and the development fleet's `127.0.0.1`, which the audit record of the same change names whole.

**The audit** (CC-89; C4.5). Each making of a subscription and each removal is one record, written in the transaction that changes the store. `push-subscribe` holds `device_id`, `host` and `endpoint_sha256`, the subscription's own. `push-unsubscribe` holds the same three of the subscription that is removed, and `why`, which has five values: `device`, the device's own `DELETE`; `replaced`, another subscription taking its place by a `PUT`, the record written before the `push-subscribe` of the one that replaces it; `revoked`, its device's revocation; `key`, a VAPID key that is no longer the one it was made under; and `expired`, its push service's word that it is gone. A record of a device's own call keeps the request's signature, as the record of every write from a device does, and names that call's `write_id` (C3.1): the `push-subscribe` of a `PUT` and the `push-unsubscribe` with `why` `replaced` before it, and the `push-unsubscribe` with `why` `device` of a `DELETE`; a record of any other `why` is the gateway's own and names none. A test that is queued (The calls, above) is one record more, `push-test`, which holds `device_id`, the `write_id`, the verdict `accepted` and the request's signature, and has no log line of its own. A `PUT` that changes nothing and a `DELETE` where no subscription stands write no record, so they name their `write_id` to no one, and spend none (C3.1). Each record is also a log line, `push.subscribed` or `push.unsubscribed`, with the record's `device_id`, `host`, `endpoint_sha256` and `why` and no other field, written once the record's transaction has committed, so that a removal which is rolled back with it, as by a revocation whose later step fails (C3.6), leaves no line as it leaves no record; but the record of an expiry has the log line of its answer and no other, `push.expired` or `push.endpoint_refused` (Answers, above).

## 8. The director's and the stewards' changes (§12.3)

John's answer 5: a build session writes R1 and R2 with tests, the director reviews them against its work in flight, and John gives his word before the reload. R6 and R8 follow the same course. The director keeps the shapes in this section stable. Each lands as its own commit.

### 8.1 What the gateway reads in the router's store

The gateway opens `director/discord-qna.sqlite3` with `mode=ro`, never `immutable`, and retries on a lock (§12.2). The schema is at `discord_qna.py:82-100`:

| Table | Columns the gateway uses |
|---|---|
| `questions` | `id` (12 hex, `uuid4().hex[:12]`, `:555`); `location` (`local/<title>` or `<remote>/<title>`); `identity` (JSON: `session`, `target`, `thread`, `host`, `remote`, `pane`, and for Pi and Codex `tool` and `runtime`, `:531-540`); `snapshot` (JSON: `body`, `question`, `options` as `{"1": "<label>"}`, `selected`, `fingerprint`, and, where set, `tool`, `confirmation`, `command_permission` (`:373`), `reply_mode: "text"` (`:319`), and R6's `escapes` and R8's `one_time`, below); `fingerprint`; `status`; `created` (REAL, Unix seconds); `reply`; `result` |
| `messages` | `message` (a Discord id) → `question` |
| `submissions` | `question`, `choice`, `enter_sent` |
| `claims` | `question`, `at` (REAL), the time of a row's claim, which the router's own registration reads (R6 and R8); the gateway reads no row of it, and counts the table in the copy's schema (C8.7) |

- **`status`** is one of `pending`, `publishing` (the scanner is posting, `:581-590`), `submitting`, `awaiting_confirmation`, `unconfirmed`, `recorded`, `resolved_elsewhere` or `expired`. Only `discord_qna.py` writes them.
- **`expired`** is a command dialog whose auto-deny timer could have beaten the next key: the router presses no key with 5 s or less left on the timer and types no text with 15 s or less left (C8.8), so no Enter was sent. The row is final and stays under the `reply` that claimed it, Discord's, the standing policy's or the app's, so that the same dialog asked again is a new row. That reply is credited with nothing: the gateway closes the item `resolved_elsewhere` with the reason `question_gone` and no winner, whoever the reply names, and imports no `expired` row of the policy's into the history.
- **`submitting`** is a row claimed and not yet settled: the router is at its walk to the chosen row, and may yet end the row `expired`. Under Discord's reply or the standing policy's the gateway reads nothing from such a row: its card stays as it is, and no row of the policy's is imported into the history. The reply is credited only once the row has left `submitting`. A row that a router killed before its settle leaves `submitting` for good is credited to the reply that claimed it 120 s after the gateway first read it so, the router's own longest run, so that its card does not wait on it for ever; such a row of the policy's that has no card is never imported. An answer of the app's still `submitting` is settled as C8.2 says.
- **`claims`** comes with R6 and R8, made by the copy's own `connect()`: a live store gains it the first time the reloaded router opens it. Until then a copy approved with it finds the table missing, which reads as drift of the stores and holds the `router` path (`router_drift`) until the first check of the stores after the reload; so the director's reload comes before the approval of such a copy.
- **The `reply` prefix names the winner**:
  - all digits: a Discord message or interaction id, so `by: discord`;
  - `policy:claude-command-approval:<id>`: the standing Yes (`:729`), so `by: policy`;
  - `app:<device>:<path>:<answer_id>`: R1, from the app, where `<path>` is `screen`, `swipe`, `keyboard`, `text` (a Reply, R6, under its `message_id`) or `chat` (a held Chat, R6 and R8, under its `message_id`);
  - `app:ha:<iphone|watch>:<answer_id>`: R1, from a notification.
- **The snapshot's marks** (CC-47), which R6 and R8 add and from which the gateway shapes escapes (C1.2). Each derives from the options as parsed, so the fingerprint is unchanged, and each is absent where it does not apply:
  - `escapes` (R6): `{"text": "<n>", "chat": "<n>"}`, a key for each escape row the menu shows: `text` for a Claude row labelled exactly `Type something.` and followed by the `Chat about this` row as the menu's last option, which is how Claude draws its own input row, so that an agent's option of the same label anywhere else marks none; `chat` for a Claude row labelled exactly `Chat about this` and for a Pi goal draft's row whose label begins `Continue chatting`, each the row's number as `options` keys it. The rows stay in `options`, and the gateway never serves them as options (C1.2). A Pi or Codex questionnaire marks none.
  - `one_time` (R8): `{"yes": "<n>", "no": "<n>"}` on a `command_permission` snapshot, the numbers of the one-time Yes and of the No, the dialog's last row. A dialog that offers a persistent permission draws three rows, `1. Yes`, `2. Yes, and don't ask again …` and `3. No, and tell Claude what to do differently (esc)`, and its `options` hold only rows 1 and 3, so that the always-allow row has no key anywhere (J7's parse, `command_choices`); a two-row dialog marks `{"yes": "1", "no": "2"}`. A three-row dialog's No is stored in one of three forms, as the pane drew it when the scanner read it: `No`, a select row, or an input row that is not in focus; `No, and tell Claude what to do differently (esc)`, the fixed row, which takes no text; and `No, and tell Claude what to do differently`, an input row in focus and empty, which reads `No, <draft>` once it holds text.

### 8.2 R1: `discord_qna.answer` with `principal: "app"` (CC-37)

**Invocation.** By subprocess under the conductor venv's interpreter (`venv/bin/python3`), through the gateway's launcher of C8.7, with one JSON object on stdin, one on stdout, and a 90 s timeout, as the bridge calls the router (`bridge.py:2552-2558`).

**Stdin**, from the app:

```json
{"principal": "app", "question_id": "2b3b5c56de32", "text": "1",
 "expected_label": "File (2) only",
 "message": "app:7c1e2b9a40d3:screen:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10",
 "signature": {"keyid": "7c1e2b9a40d3.sig",
               "signature_input": "inbox=(\"@method\" \"@path\" \"@query\" \"content-digest\");created=1794090005;keyid=\"7c1e2b9a40d3.sig\";nonce=\"NmkxjQ3gLBio8-S9irAVuQ\"",
               "signature": "inbox=:3EpWDarkw3uWk4rHluHZqR5CD/s49oF+em/UBgQDQew40tiAne2zwdooZkazK16UX8bqL1v3GxzdLiKnHznAAw==:",
               "content_digest": "sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:"}}
```

From a notification, `message` is `app:ha:iphone:<answer_id>` (the gateway's UUID), and `signature` is `{"ha_nonce_sha256": "<64 hex>", "ha_user_id": "<id>", "ha_source": "iphone"}`.

- **`expected_label`** is the label John chose: the option's `label` exactly as the item served it (C1.2). R1 compares it with the snapshot's own label for that number, `snapshot["options"]["<text>"]`, under the rule that the gateway's own join of §4.9 also uses, so the two agree by construction:
  - normalize each side: every run of whitespace (newlines included) becomes one space, the ends are trimmed, one trailing `(Recommended)` is removed, and the ends are trimmed again;
  - they match when the normalized labels are equal, or when the normalized snapshot label followed by one space begins the normalized `expected_label`, because the pane showed only the first line of a wrapped label.

  A label the sanitizer changed (a masked credential) therefore fails, and the answer is refused: it fails closed.
- **`message`** becomes the row's `reply`. It must match `^app:(?:[0-9a-f]{12}:(?:screen|swipe|keyboard|text|chat)|ha:(?:iphone|watch)):<uuid>$`; the paths `text` and `chat` are R6's and R8's (C8.8).
- **`signature`** is one of the two shapes, at most 4 KiB serialized. R1 writes it to `task-log.md`, verbatim, and does not verify it.

**What R1 does**, in order; the Discord path and the policy path stay as they are:
1. With `principal` absent, today's path runs unchanged.
2. Shapes: `question_id` `^[0-9a-f]{12}$`, `text` `^[1-9][0-9]?$`, `expected_label` 1 to 500 characters, `message` and `signature` as above. Otherwise refused, `bad_request`.
3. The row by id, `SELECT * FROM questions WHERE id=?`, as the policy path does (`:711-712`), with no join on `messages`, so a card Discord never took can be answered. None: `not_found`.
4. **Replay.** When the row's `reply` equals `message`, it returns the stored outcome with `replayed: true`, and touches nothing. A replay of an answer whose row is `expired` is `refused`, `not_pending`, with `row_status` `expired` and the answer's own `message` as `winner`.
5. `publishing`: refused, `publishing`, nothing written. The gateway calls again once it reads `pending`, which is safe because no key was pressed (P-F3).
6. Any other status but `pending`: refused, `not_pending`, with `row_status` and `winner` (the row's `reply`).
7. `text` must be one of the snapshot's numbers and not a `CUSTOM_CHOICE` label (`:730-736`): `invalid_choice`, `custom_choice`.
8. `snapshot["options"][text]` must match `expected_label` by the rule above: else `label_mismatch`.
9. `Live.validate()` (`:461-487`). A `ValueError` or `RuntimeError` gives `session_changed`, with no write. On the director's line as recomposed on AR1 (8290d01, 10abc17), which carries AR1's box guard on the app path, for a row whose snapshot's `tool` is `pi`, the pane is then read once: while pi-ask-user's box or Pi's own input form is open in it, over the question, the answer is refused `box_open`, before any claim and with no write, the row left `pending` and no key sent, since the box would take a typed character as its filter and an Enter as its answer. The director's corrected line (01a6eb0) refuses two cases more in the same way, before any claim, the row left `pending` and no key sent: `pane_in_mode`, read first, after `Live.validate()` and before the box guard, where the pane is in a tmux mode, as copy mode, at the answer's read; and `box_card`, after the box guard's capture and before the form is read, where the question is a pi-ask-user box's own card (its snapshot's `box`) and no box is drawn in the pane at that moment, the app never answering a box's card. A copy from before that line sends neither reason.
10. The fingerprint check, as today (`:739-743`), which marks the row `resolved_elsewhere`: `changed`. With R8, a `one_time` dialog whose No row holds a draft that this call did not type is `changed` the same way, for every op: the dialog is being answered at the pane, and Enter on that row would send the draft as John's (C8.8).
11. The claim, as today (`:747-751`). When no row changed, it re-reads: its own `reply` means a replay; another's means `claimed`, with `winner`.
12. The keys, Enter and confirmation, unchanged (`:753-793`).
13. `main()` writes the task-log line and runs `sync_statuses()`, as today (`:803-818`), so Discord's card follows the app's answer. With R6 and R8 the sync is bounded to 60 s from the call's start, so that it never holds the call past the gateway's 90 s once the keys went; a card not edited by then follows at the scanner's next pass.

**Stdout:**

```json
{"handled": true, "principal": "app", "question_id": "2b3b5c56de32", "status": "recorded", "reason": null,
 "row_status": "recorded", "winner": null, "replayed": false, "enter_sent": true,
 "response": "Q:2b3b5c56de32: selected 1. File (2) only (Recommended). The menu advanced; a multi-question form may still need further answers or final submission."}
```

| `status` | `reason` | Gateway's receipt and item state |
|---|---|---|
| `recorded` | `null` | `recorded`; `answered` |
| `awaiting_confirmation` | `null` | `awaiting_confirmation`; it watches the row, and after 2 minutes unsettled it becomes `uncertain` |
| `unconfirmed` | `null` | `unconfirmed`; `uncertain`, never retried |
| `expired` | `null` | `refused`, code `not_sent`, "Not sent"; the item closes `resolved_elsewhere`, reason `question_gone`; never retried, never counted toward pausing the session's answers (§13.9) |
| `submitting` | `in_flight` (replay only) | as the row settles |
| `refused` | `publishing` | wait up to 60 s for the row to read `pending`, then call once more; otherwise `refused`, "Not sent" |
| `refused` | `not_pending`, `claimed` | `refused`, with the winner; the item follows the row. When the row reads `expired`, nobody answered: `refused`, "Not sent", with no winner and uncounted, and for a replay of the answer's own expired row the item closes as for `expired` |
| `refused` | `changed` | `refused`: "That question changed or was answered locally. No input sent." |
| `refused` | `session_changed` | `refused`; the item marked `rereading` |
| `refused` | `label_mismatch` | `refused`: "Labels differ: answer in the pane"; the item takes `needs_pane` |
| `refused` | `box_open` | `refused`: "Not sent: a box is open in the session; answer it there first"; the item goes back `open` in its run, reason `null`, since its row is `pending` still; never retried, and not counted toward pausing the session's answers (§13.9) |
| `refused` | `box_card` | `refused`, code `box_open`: "Not sent: a box is open in the session; answer it there first"; the item goes back `open` in its run, reason `null`, since its row is `pending` still; never retried, no alarm in the gateway's log, and not counted toward pausing the session's answers (the design's section 13.9) |
| `refused` | `pane_in_mode` | `refused`, code `not_sent`: "Not sent"; the item goes back `open` in its run, reason `null`, since its row is `pending` still, to be answered again once the pane is out of its mode; never retried, no alarm in the gateway's log, and not counted toward pausing the session's answers (the design's section 13.9) |
| `refused` | `invalid_choice`, `custom_choice`, `bad_request`, `not_found`, and any reason that this table does not name | `refused`, code `not_sent`, "Not sent", the item `refused`, and an alarm in the gateway's log (`router.bug`): these mean a bug |
| `error` | `routing_failed` | settle from the row: its `reply` ours and `submitting` means `uncertain` after 90 s; `pending` means `refused`, "Not sent"; `expired` means `refused`, "Not sent", the item closed as for `expired` when its `reply` is ours, and following the row otherwise |

- Exit status 0 whenever stdout holds the JSON. Anything else, or a timeout, is `error`, and the gateway settles it from the row in the same way. The gateway never retries a call that may have pressed a key.
- An `expired` answer is settled the same way wherever the gateway meets it: from R1's stdout, from the row after a call that told nothing, by the engine's reading of the row at a later tick, and at a start for a card left `sending`. John's answer reads "Not sent", and the card leaves the stream as `Question gone`, since Claude's own timer denies the dialog within seconds.
- A stdout of `{"handled": false}`, which R1 never answers to the app's payload and a copy approved before R1 landed does, finding no row by the Discord reference that the payload lacks and so pressing nothing, refuses the answer `not_sent` with C11.1's `needs_pane` line, no row read; the call's record names the reason `copy_lacks_r1`, and the gateway's log `router.copy_lacks_r1`.
- **The task-log line** keeps its prefix, so the director's tools read one stream:
  `\nDiscord Q&A: {"at": <float>, "principal": "app", "question_id": "...", "reference": null, "reply": "<message>", "result": "<response>", "status": "...", "signature": {...}}\n`

**R1's other obligations**, from §12.3:
- `publish()` resets with `… WHERE id=? AND status='publishing'` (today unconditional, `:590`), treating a row already answered as done.
- `TASK_LOG = ROOT / "task-log.md"` becomes a module constant, used by `main()` in place of the inline path at `:811` (C8.7).

### 8.3 What the gateway reads in the discussion store

The gateway opens `director/direct-threads.sqlite3` read-only. The schema is at `direct_threads.py:22-41`:

| Table | Columns |
|---|---|
| `discussions` | `id` (24 hex, `:166`), `location`, `identity` (JSON, `:69-83`), `context`, `state`, `thread` (a Discord thread id or `NULL`), `created`, `error` |
| `turns` | `event`, `discussion`, `body`, `prompt`, `state`, `baseline`, `send`, `created`, `result`, and R2's four columns (C8.4) |
| `request_owners`, `turn_requests` | `discussion` or `event` → `request` |
| `surface_messages`, `shown_messages` (AR1, the conductor's 041c845) | `discussion`, `digest` (16 hex), `request`, `context`, `created` (REAL): in the first, a later message that the session wrote under the request a discussion's surface stands for; in the second, the session's current completed message as the worker shows it after a hold (C8.4). The gateway reads both (below) |
| `posts` | `key`, `channel`, `state`, `message`, of the rows that are the receipts of a later message's and of a shown message's Discord posts, one row for each part of a post, keyed `later:<discussion>:<digest>:<n>` and `shown:<discussion>:<digest>:<n>`; and, for their `channel` alone, of the receipts of a discussion's opening, `opening:<discussion>:<n>` in a thread and `surface:<discussion>:<n>` in the main channel, and of a turn's outcome, `outcome:<event>:<n>`. A key may end `:destination:<channel>` (below, "A discussion moved to a thread"). The gateway reads these rows and these columns, and nothing else of the table |
| `reply_locations` (the conductor's 6f71f03) | `event`, `channel`: the channel in which each turn of a discussion was written, kept when the director moves the discussion to a thread. The gateway reads it where the store has it (below) |
| `turn_bindings`, `surfaces`, `holds_to_show` (AR1, the conductor's 041c845), `turn_answers` (the director's line as recomposed on AR1, 8290d01 and 10abc17) and `turn_shown` (the handover, C8.4) | the director's own: what a reply is bound to, a discussion's surface and its kind, the holds still to be shown a message, when an app turn's row first held its answer, and what the chat showed when a turn of the inbox's was written. The gateway reads none of them |

- **Discussion states**: `new` (`:179-180`), `opening` (`:280`), `active` (`:295`). d2 found rows in `settled`, which this code does not write; the gateway treats any state outside the three as inactive. At 6f71f03 a discussion that was `active` is `new` once more while it is moved to a thread (below).
- **Turn states**: `received` (`:309-310`), `submitting` (`:381`), `waiting` (sent and awaiting completion, `:386`), `ready` (`:402`), `done` (`:410`), `held` (`:348`). At 9ee41da (the conductor's `main` since 2026-11-07, `direct_threads.py` identical to 0a56f95) there is a seventh, `notice` (`:363`, `:391`, `:405`, `:425`): the session has answered and the turn's Discord notice is still to post; an app turn never enters it (R2 holds it at once), and the gateway treats a Discord turn in `notice` exactly as `done`.
- `result` holds the matched reply for `ready` and `done`, and the hold's reason for `held`. On the recomposed line an agent inbox turn's held `result` is AR1's sentence, `Not sent: <reason>. Nothing was typed into the session.` for a hold before any send or `Delivery held: <reason>. Your reply may have reached the session, so it is not sent again.` for one after, ending with the inbox's form, what a later reply is put to, which is one of three constants, or, in a thread's discussion without a thread, for either kind of turn, `This discussion has no Discord thread in which the session's current message could be shown. Check this session locally.` (`INBOX_NO_SURFACE`). `INBOX_AFTER_HOLD` stays as it is at 10abc17, word for word, for a turn handed over with nothing: it says that the inbox does not show the post of the session's current message; its sentence that a reply from the inbox is typed again does not hold after a hold that followed a send (C8.4). The form for a turn handed over with what the chat showed (C8.4) is a constant of its own, `INBOX_AFTER_HOLD_SHOWN`, for a turn held with nothing typed, whose words are the director's commit's: it says that the session's current message joins the chat once Discord holds its post, and that a reply written under it is put to it. Where such a turn's own hold followed a send, the director's corrected line (01a6eb0) ends the result with a third, `INBOX_AFTER_SENT_HOLD_SHOWN`, since after such a hold a reply is typed only under a question whose name proves that it was written after the hold, one made after it (C8.4), which the second form's last sentences do not say. Its words are: `The session may have moved on, so nothing that stood before is answered now. Its current message is posted to this discussion in Discord once it has one, and a reply made to that post there is put to it. From this chat a reply is typed again only where it was written under a message that was made after this reply was held: that post, a message shown after a later hold, a later message, or the answer to a reply made since. One written under an earlier message is not typed, though that post repeats it.` The gateway parses none of the three and serves none: a held turn reads by its `hold` alone (C2.2, C11.4), so that a turn whose result ends with the third reads `Held: input may have landed; check the session` or `Held: no reply yet; check the session`, with no Send again, and its `result` is never an agent's message.

**Later messages and messages shown after a hold** (CC-74). Two kinds of a session's messages are no turn's reply and reach Discord by posts of the director's own: a later message that the session writes under a request whose surface stands, which the scanner's registration records in `surface_messages` and its delivery posts under the receipts `later:<discussion>:<digest>:<n>`; and the session's current completed message, which the worker records in `shown_messages` after a hold and posts under `shown:<discussion>:<digest>:<n>` (C8.4). A shown row's `digest` is the director's own (`show_current`): the first 16 hexadecimal characters of `sha256(event + "\n" + context)`, taken over UTF-8, where `event` is the event of the held turn that the message was shown for and `context` is the row's words as the director wrote them; so the message shown for a hold is known by its digest and that turn's event, and by nothing else that the store keeps. While the approved copy carries the marker `handover` (C8.9), the gateway shows both in the session's chat, so that the chat ends with the message that a reply from it is bound to:
- **The read.** Both tables, and of `posts` the rows whose keys begin `later:` or `shown:`, are read in the one transaction that reads the discussions and their turns, so that all of it agrees. A store that lacks one of the tables, as one made before AR1, reads as holding no row of it, and is not unreadable for that.
- **The message.** A row of a discussion that the chat is shaped from makes one agent message (C2.2): `from` `agent`, `via` `null`, `text` the row's `context`, sanitized as every text of the chat is, `format` `markdown`, `ask` as any agent's message has one, `at` the row's `created`, and `binding` the row's discussion. It is stored once, under the source key `later:<discussion>:<digest>` or `shown:<discussion>:<digest>`, as an opening is stored under `disc:<discussion>` and a reply under `reply:<event>`, and its `message_id` is the gateway's (C2.2). A row older than 30 days makes none, as a turn that old makes none, and a discussion counts toward its session's chat while its creation, its newest turn or the newest of its rows that make a message is within those 30 days, so that a later message under a surface older than that, with no turn since, still has a chat to join. Where the row's message is the chat's newest agent message, the chat's `since`, `ask`, `chat.quick_replies`, `chat.last_agent_at` and risk are read from it as from any newest agent message (C1.1, C1.2), so that the display digest (C5.1) moves with its ask, and a notification that showed the message before it is refused as any whose digest moved (C7.3, C7.5).
- **Only once Discord holds it** (the coordinator's ruling of 2026-11-14, for John to confirm). A row makes its message only while it has a receipt and every receipt of it is `done` with a Discord message id, all digits, among the receipts of the channel where its discussion now stands ("A discussion moved to a thread", below): that is when the director itself counts the post as a question that a reply may answer (C8.4), so the chat never ends with a message that the director does not yet count. A Discord outage therefore keeps the message from the chat until its post succeeds.
- **An equal shown message makes none.** A `shown` row makes no message where its `request` is that of the discussion's message before it and its `context` has, with white space folded, that message's words: the session's current message after a hold is most often the chat's last message again. The message before it is the newest that the chat shows of the same discussion at or before the row's `created`: the opening, whose request is the discussion's (`request_owners`); a turn's reply, whose request is the turn's (`turn_requests`); a later row; or a shown row that made a message. It is judged whatever its age: a row that repeats a reply, a later row or a shown row older than the 30 days is still equal to it, so that no row becomes a message, and brings no chat back, because the message it repeats has aged past them. It is a message of the discussion's own, one that the director holds: a message that the chat holds from another source, a prose question's or a reply of the direct route, is never the message before a row, whatever its words. The comparison is the director's own (C8.4), made on the texts as the director wrote them, before the sanitizer, so a reply written under that last message is one that the director binds to the shown one. One shown message is excepted, the one shown for a hold that followed a send (next).
- **The message shown for a hold after a send always joins the chat** (the recovery post; the coordinator's ruling of 2026-11-19). A `shown` row makes its message, whether or not it repeats the discussion's message before it, where its `digest` is `sha256(event + "\n" + context)[:16]` for its own `context` and the `event` of a turn of its discussion whose `state` is `held` or `notice` and whose `hold` is not `not-sent`: `uncertain`, `no-reply`, or none on its row, which is how the director counts a hold that followed a send (C8.4). After such a hold the held reply may have reached the session, and the director types a later reply from the inbox only where that reply names a message that was made after the hold: the message shown for that hold, the message shown for a later hold, a later message, or the answer to a reply made since (C8.4). The app can name only a message that its chat lists, so the chat lists this one, the same words a second time where it repeats the chat's last message. It is every row's message otherwise: stored once under its row's source key, at the row's `created`, only once Discord holds its post, and not past the 30 days. It is the message before each shown row after it, so the message shown for a later hold that repeats it makes none. And it is an agent's new message as any row's is ("When the chat is shaped again"): it brings a closed chat back to the stream where it is then the chat's newest agent message, and the chat's `since` is its time; with the same words it leaves the chat's `ask`, and so the display digest (C5.1), as they were, so that no notification changes for it, and the notifier, which knows items and no message, gives the chat no arrival for it (C7.8). The message shown for a hold before which nothing was typed (`not-sent`) keeps the rule above: a reply that waited behind such a hold is bound to the shown message that repeats what it names (C8.4), and needs no second message to name.
- **Nothing is shown twice.** The director records no later message for a turn's own answer, nor for the opening's own words, so no row repeats a `reply:` or a `disc:` message, and the gateway compares none. The scanner's page for a later message carries its discussion's id (`discussion_id`), and a question's page that carries one makes no `page:` item and joins no chat, a discussion's question being its chat's own message already, so that the row is the message's one source.
- **When the chat is shaped again.** A row that the store gains, and a receipt of a row that changes its state, is a change of what the chat is read from, as a turn's row that moves is: the message appears at the first tick that reads its last receipt `done`. It brings the chat back to the stream, as an agent's message that the store did not hold does (§7.3), only when it is then the chat's newest agent message; one that joins the chat before a message it already holds, as a row made long before the copy carried the marker may, takes the place its time gives it and brings nothing back. The chat's newest agent message is here, and wherever a chat that discussions fill is shaped, the newest that the gateway's store holds for the chat from any source, by `at` and then `seq` as a chat lists its messages (C2.2): a discussion's opening, a reply, a row's message, and as much a prose question's message (CC-9), a reply of the direct route (C8.6), or a message that the store took earlier and that is shaped no longer, a reply past its 30 days among them. So a row older than a prose question that the chat already holds brings nothing back, and a chat shaped again while such a message is its newest keeps that message's `since`, `ask`, `chat.quick_replies`, `chat.last_agent_at` and risk: the ask and the chips of an older question of the discussion are never written over them. This reading is the marker's too: without it a chat is stored as its shaper reads it (below).
- **Withdrawal's rule 5** (C1.8) counts the `request` of every row of the chat's discussions, shown or not yet, among the requests that the chat knows, beside its discussions' and their turns': a later message can stand under a request that no discussion and no turn owns, and the `question` read that finds that request would else close the chat as `Answered in the pane`. It counts as much the request of every send of the gateway's own direct route to the session (C8.6), whatever that send's state, as a poll of its reply gave it: John's reply under a message that the director does not hold is typed so into a session that a discussion binds (C3.4, CC-75), and so is the label of a declared poll's option (C8.12), and each is a human request that the gateway did send. While a send that may have typed, one for which agent-deck was called and which it did not refuse, has no request on record, the chat is not judged at all, as while a turn's request is not on record, since any request would then read as one that the gateway did not send; a send that typed nothing counts for nothing.
- **A discussion moved to a thread** (the conductor's 6f71f03, `[conductor.discord] attention_only`). With that setting on, every prose question's discussion is a thread's from its first row, and a discussion that lived in the main channel (`surfaces.kind` `channel`, no `thread`) is moved at its next publish, by `publish` itself. The gateway reads neither the setting nor `surfaces`; it reads what the move leaves in the rows it already reads.
  - **What the director writes.** In one transaction the surface becomes a thread's, `reply_locations` takes each of the discussion's turns with the main channel's id, and the discussion's `state` goes back to `new`. `publish` then claims the thread's creation (`opening`), keeps the thread's id once Discord made it, posts the opening there under `opening:<discussion>:<n>`, makes the discussion `active`, and posts each later message again. A post made again in another channel keeps the receipt it had, confirmed or not, and takes a second one whose key is the first one's and `:destination:<channel>` after it (`post`): `later:<discussion>:<digest>:<n>:destination:<thread>`. The session's answer to a reply made in the main channel, and a message shown there after a hold, are not posted again. A thread whose creation Discord refused is not asked for a second time: the discussion stays `opening` with no thread.
  - **What the director then counts.** `question_posts` counts a post by its receipts in the discussion's present channel alone, its thread, or the main channel while it has none. So after a move the surface's questions are the opening and the later messages as posted in the thread, and whatever is posted there from then on; the old channel's posts are questions no more. A question's name (C8.4) is the row's and holds neither the part nor the destination, so a moved later message is `later:<discussion>:<digest>` as before, and what the gateway hands over for it is unchanged.
  - **Receipts.** The gateway names a post by its receipt's key without the last `:<n>` and without the destination, so that the receipts of both channels stand under the one name, and a message is stored once, under the row's source key, wherever it was posted. A row is posted ("Only once Discord holds it") by its receipts whose `channel` is its discussion's `thread`, once the discussion has one; while it has none, by all of them, since such a discussion has posted nowhere but the main channel, whose id the gateway does not read. A row of the old channel that is not posted again therefore makes no message from then on; a message that the store took earlier stays in its chat, as every stored message does, so the move takes nothing of a chat's history.
  - **A message shown in the thread always joins the chat where it repeats one that does not stand there.** "An equal shown message makes none" holds only for a message that stands in the thread as the director counts a post there: by its receipts in the thread, at least one, each `done` with a message id. A `shown` row makes its message though it repeats the discussion's message before it where that message is the opening and the opening has a receipt and does not stand so, none of its post being in the thread or a part of it there being still on its way, as when `publish` failed after the thread was made; or is a turn's reply whose outcome has a receipt and does not stand so; or is one whose outcome has no receipt at all while `reply_locations` places its turn in another channel, as the answer to a reply from the inbox in the main channel does, for which nothing is posted (C8.4). The director counts such a message no more, so a reply written under it is held `not-sent` (C8.4); the session's current message is then shown in the thread and joins the chat, the same words a second time, and Send again names it and is bound to it.
  - **The binding.** A discussion that is `new` and whose opening has a receipt of the main channel's (`surface:<discussion>:<n>`) is one that the director is moving, and it still binds its chat (C1.2): `chat.binding`, `chat.route` and the chat's messages stay as they were. The state lasts from the move's first transaction to the claim of the thread's creation, which follow each other at once unless the store is locked or the worker stops between them. A message accepted meanwhile is the discussion's, and R2 refuses it as `discussion_inactive` (C8.4): it reads Not sent, its text kept, and nothing is typed. The chat being bound, a reply that goes by the direct route (C3.4) stays under that route's check of one writer at a time (C8.6), which reads nothing for a chat that binds none: unlike a discussion that was never published, one that is being moved may hold a turn that is not settled. A discussion that is `new` with no such receipt was never published, and binds nothing, as before.
  - **A discussion left `opening` with no thread** is a thread's discussion without a thread from then on (below). Its posts all stand in the main channel still, so its rows count as they did.
  - **With the setting turned off again** nothing moves back, and the director counts every receipt of a post once more, the old channel's with the thread's. The gateway goes on counting the thread's alone. The two differ only for a post whose old receipt was never confirmed, and for a message shown before the move: a reply under one that the director does not count is held, as any is (C8.4). Where that one is a later message which the gateway alone counts, the message shown after the hold repeats it and makes none ("An equal shown message makes none"), so Send again names the later message again and is held again, until the session says something new.
- **A thread's discussion without a thread shows nothing more** (the coordinator's ruling of 2026-11-14). The director posts no message after a hold for it and publishes no later message of it, so no row of it has a receipt, and `INBOX_NO_SURFACE` stands (above).
- **Without the marker** none of this is shown and rule 5 counts no row: such a copy holds a reply from the inbox whose question is one of these messages, unless it repeats the message the chat ends with (`NOT_IN_INBOX`, C8.4), so that showing them would only invite that hold. A message that the store took while the copy carried the marker stays in its chat. Nor is a chat that discussions fill then read from its newest agent message of any source: at each shaping its `since`, `ask`, `chat.quick_replies`, `chat.last_agent_at` and risk are those of the newest of its discussions' openings and replies, as before the handover, so that a prose question's message or a reply of the direct route gives the chat its ask and its chips only from the time it is stored until the chat is next shaped. A reply from such a chat is still submitted to the discussion and typed under the discussion's newest question (C8.4, the 20 s rule), no reply going by the direct route without the marker (C3.4), so chips that stood steadily under another message would only invite a tap that is typed under that question; and a copy without the marker behaves as it did before the handover. A copy that gains the marker shapes each chat again, which then reads from its newest message of any source.

### 8.4 R2: `direct_threads.submit(discussion_id, body, event_id)` (CC-38)

**Invocation.** Through the launcher (C8.7), under the conductor venv, one JSON object on stdin and one on stdout, with a 25 s timeout. R2 provides `submit(discussion_id, body, event_id, shown=None) -> dict` and `submit_main()`, which reads stdin and prints the result. `python3 director/direct_threads.py submit` runs it from the live tree, for the director's own tests.

```json
{"discussion_id": "9a8b7c6d5e4f3a2b1c0d9e8f", "body": "Append speed most, size least. Keep it greppable.",
 "event_id": "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"}
```

- `event_id` is `app:<device>:<message_id>`, or `app:ha:<iphone|watch>:<uuid>` for a reply from a notification. A Discord turn's event is all digits, so the two never collide.
- `body` is the gateway's sanitized text, 1 to 4,000 characters.
- **The handover** (CC-74). Stdin has one of two key sets, and `submit_main` refuses any other as `bad_request`: the three keys above, or the three and `shown`:

  ```json
  {"discussion_id": "9a8b7c6d5e4f3a2b1c0d9e8f", "body": "Append speed most, size least. Keep it greppable.",
   "event_id": "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "shown": "opening:9a8b7c6d5e4f3a2b1c0d9e8f"}
  ```

  - `shown` is what the chat showed when John wrote, as the gateway captured it at acceptance (C3.4), in the director's own name for a question that a reply may answer: `opening:<discussion>`, a discussion's opening; `answer:<event>`, the session's answer to the turn of that event; `later:<discussion>:<digest>`, a later message under the same request; `shown:<discussion>:<digest>`, a message shown after a hold, the last two as their receipts are keyed, without the part's number (C8.3); or `other`, for a chat that ended with anything else.
  - The gateway sends the second set only while the approved copy carries the marker `handover` (C8.9), as its record of the copy says when the submit is made, and only for a write that holds a capture (C3.4). In every other case it sends the three keys alone: a copy without the marker refuses a fourth key as `bad_request`.

**What `submit` does:**
- It checks the shapes: `event_id` against `^app:(?:[0-9a-f]{12}|ha:(?:iphone|watch)):<uuid>$`, and `discussion_id` against `^[0-9a-f]{24}$`; and `shown`, where stdin gives it, against the one pattern `^(?:opening:[0-9a-f]{24}|answer:(?:[0-9]+|app:(?:[0-9a-f]{12}|ha:(?:iphone|watch)):<uuid>)|(?:later|shown):[0-9a-f]{24}:[0-9a-f]{16}|other)$`, matched against the whole text as the event's is. A `shown` that is no text, `null` among them, or that does not match is `bad_request`, and nothing is saved.
- It requires the discussion in state `active` or `opening`, as `receive()` does (`:304`). From R5, a discussion without a thread is `active` too. A discussion that the director is moving to a thread is `new` until its thread's creation is claimed (C8.3, "A discussion moved to a thread"): a submit made then is refused `discussion_inactive`, the gateway keeping the chat bound for that time; and no turn of the inbox's moves a discussion (the coordinator's ruling of 2026-11-16, for the director's line as composed on 6f71f03).
- It runs `INSERT OR IGNORE INTO turns (event, discussion, body, prompt, state, baseline, send, created, result) VALUES (?, ?, ?, NULL, 'received', NULL, NULL, <now>, NULL)`, naming its columns, since R2 adds columns.
- Where stdin gave `shown` and the insert made the row, the same transaction keeps it: `INSERT INTO turn_shown (event, shown) VALUES (?, ?)`. So a turn's row never stands with its handover unwritten. An ignored insert writes none: the first submit's stands, and `shown` is no part of what a duplicate is compared by.
- When the insert was ignored, it compares the existing row: the same discussion and body is a duplicate; anything else conflicts.

**Stdout:**

```json
{"status": "saved", "reason": null, "event_id": "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d",
 "discussion_id": "9a8b7c6d5e4f3a2b1c0d9e8f", "state": "received"}
```

| `status` | `reason` | Gateway |
|---|---|---|
| `saved` | `null` | delivery `saved` |
| `duplicate` | `null` (`state` is the existing turn's) | treat as saved |
| `refused` | `bad_request`, `unknown_discussion`, `discussion_inactive`, `empty_body`, `body_too_long`, `event_conflict` | the message stays in the composer, "Not sent · Send" |

On a non-zero exit or a timeout, the gateway looks the event up read-only. A row means it was saved; no row means it was not, and the text goes back to the composer. A submit inserts and never types, so this check is safe. A store that cannot be read then tells neither, and nothing is called again: since R2 may have saved the turn, the message stays `sending`, its hold applied (C2.3), until a row that R2 did insert takes it over at the gateway's next read of the store (C2.2). A message still `sending` that no submit of the gateway's is at work on is settled from its turn's row, at a start and at each of the engine's ticks: once R2's bound (its timeout and a grace) has passed since its submit began, and at once when no submit began.

**The turn row gains four columns** (CC-38). R2 adds them with `ALTER TABLE turns ADD COLUMN` when `PRAGMA table_info(turns)` lacks them, and every insert names its columns, `receive()`'s at `:309-310` included.

| Column | Type | Written |
|---|---|---|
| `wait` | TEXT | by the worker each tick in which a `received` turn waits: `queue-prior` (`:357-361`), `queue-source` (`:366-370`), `queue-editor` (`:374-377`); `NULL` once it moves on |
| `wait_at` | REAL | Unix seconds of the last tick that recorded `wait`: the worker's heartbeat for that turn |
| `sent_at` | REAL | when the send returned and the turn became `waiting` (`:386`) |
| `hold` | TEXT | with state `held`: `not-sent` (failed before `submitting`: validation, or a Discord turn's 30-minute expiry; on the recomposed line also a reply from the inbox that its binding refuses, below), `uncertain` (failed between `submitting` and a confirmed send, `:381-395`), `no-reply` (sent; no completion within the hour, or its transcript became unreadable) |

**`turn_shown`** (CC-74) is the handover's table, `event` TEXT PRIMARY KEY and `shown` TEXT NOT NULL, made by the copy's own `connect()` as its other tables are. A row says what the chat showed when that turn was written; a turn without one was handed over with nothing. A live store gains the table the first time the reloaded worker opens it. Until then a copy approved with it finds the table missing, which reads as drift of the stores and holds the `discussion` path (`router_drift`), as C8.1 says of `claims`; so the director's reload comes before the approval of such a copy. The corrected line (01a6eb0) adds a column in the same way, `turns.held_at` REAL, the moment a turn came into its hold, which the copy's `connect()` adds to a store that lacks it and by which the worker judges a reply after a hold that followed a send (below). The gateway reads nothing of it: its read of `turns` names each column that it takes, so the column changes no turn that it reads. But a copy approved with it, before the reloaded director has opened the live store, finds the column missing, which reads as drift of the stores as a missing table does, so for that copy too the reload comes first. What is missing goes by what has opened the store: in one that the line's earlier commits had opened, the column alone, `turns.held_at`, and the `discussion` path is held; in one that only the conductor's main (0e68b82) has opened, the router's `claims` too, and of the discussion store `turn_answers`, `turn_shown` and R2's four columns with it, so that both paths are held. Either way no second approval clears the pause: the first check of the stores after the reloaded director's connect does. The reverse is no drift: the gateway looks in the live store for each table and column that the copy's own `connect()` makes (the launcher's `schema`, C8.7), and a table or a column that only the live store has is none. A store that the corrected line has opened keeps the column and the moments in it, and a copy of an earlier commit, the line as it was before or main, approved again for a rollback, is paused by nothing of the stores; the earlier director's own connect then adds nothing and takes nothing away.

**The marker.** A copy whose `submit` takes `shown` and whose worker binds by it sets `direct_threads.APP_HANDOVER = True`, which the launcher reports as `handover` (C8.9).

**R2's obligations**, from §7.4 and §12.3:
- **The conditional claim**: `UPDATE turns SET state='submitting', baseline=?, prompt=? WHERE event=? AND state='received'`, going on only when one row changed (today unconditional, `:381`).
- **The prompt's first line** for an app turn: `John replied in the agent inbox for this session.` The rest keeps today's form (`:379`): `\n\nQuestion/context:\n` + context + `\n\nJohn:\n` + body.
- **App turns stay off Discord** (CC-38).
  - In a discussion with a thread, an app turn's final `outcome()` posts only `Continued in the agent inbox`.
  - Its wait notes and its held-error post (`:346`) post nothing, because the row now carries `wait` and `hold`.
  - In a discussion without a thread, nothing is posted for any turn.
  - On the director's line as recomposed on AR1 (8290d01, 10abc17) an app turn has one post more: after its hold, the session's current completed message, posted into its thread, or into the channel on a main-channel surface (`surfaces.kind` `channel`), and nowhere in a thread's discussion without a thread. The held row and that queued post are one write. The handover leaves that post as it is (the coordinator's ruling of 2026-11-14, for John to confirm): the row and the receipts by which the chat shows the message (C8.3) come from it, and a reply made in Discord needs it.
- **What a reply from the inbox answers, on the recomposed line.** The turn is bound once, at the first tick of the worker that finds no earlier turn of its session unfinished, and the binding is kept (`turn_bindings`). What it is bound to goes by whether the turn has a row in `turn_shown`.
  - **A turn handed over with what the chat showed** is bound by identity, and by no clock. N is the surface's newest question at that tick, among the opening, each later message, each message shown after a hold, and the session's answer to each reply made in the surface: a post counts once Discord holds every part of it; the answer to a turn of the inbox's counts from the moment its row first held it (`turn_answers`); and an opening, or the answer to a finished turn, for which no receipt was ever made stands as it stands today, before every receipted post (`question_posts`), so that the opening of a thread's discussion without a thread, which is never posted, is a question that `shown` may name and a turn may be bound to. H is the question that the turn's `shown` names, among the same. The turn is bound to N, to its request and its words, only where H is N, or where N has H's request and, with white space folded, H's words, which is how a message shown after a hold stands to the message it repeats. Where the surface has no question yet, or N has no native request on record, the turn is bound to nothing and held `not-sent`, as today and under today's reason, whatever `shown` names. Such an N is an opening, a later message or a message shown after a hold: a turn's answer for which no native request is on record (`turn_requests`) is no question of the surface at all, as today, so that it is never N, and a reply that names it is held as naming no question of the surface (`NOT_THIS_DISCUSSION`, below) where the question before it has a request. Anything else is held `not-sent`, nothing typed, under one of two fixed reasons: `SUPERSEDED`, where H is a question of the surface and N is another, so that John wrote under a message that the session has since moved past; and `NOT_THIS_DISCUSSION`, where `shown` names no question of the surface: `other`, a post of another discussion, or a post that the director does not count. The rule after a hold holds for such a turn as for any, and is applied to N before H is looked for: once a reply of the surface was held, N answers nothing unless it was posted after that held reply's own place (its row's time for a reply from the inbox, its message id for one made in Discord; the place, not the moment of the hold), so a reply written before the session's current message was shown is held (`NOT_SHOWN`); and in a thread's discussion without a thread, where nothing is shown, a hold before which nothing was typed is passed over, and one after a send is not. After a hold that followed a send (`hold` `uncertain` or `no-reply`, or no kind on the held row, as `held_before` counts one), in a surface that takes replies, more is asked, and H is weighed for it before anything else of H is (`written_after`; S1 of the whole-branch review of 2026-11-15, and the director's reviews of 2026-11-19, whose line at 01a6eb0 takes the place of b3b7ec6's test of the turn's own row against a post made since the held reply): the turn is held `NOT_SHOWN` too unless the question that its `shown` names is a shown message, a later message or an answer whose own row was made after the moment the held reply came into its hold. That moment is `turns.held_at` of the held reply, a column that the line adds and that every write which holds a turn sets, once (`HELD_AT`). The order is that of making on the director's own clock, and the comparison is strict: `held_at` against the named row's `created`, which is `shown_messages.created` for a shown message, `surface_messages.created` for a later message, and for an answer `turns.created` of the turn that it answers, which is older than the answer, the store keeping no time of the answer itself for a Discord turn. The proof rests on what the agent inbox can draw: a later or a shown row once Discord holds its post, and an answer from the moment its turn's row holds it, so none before the store held its row; and the app names only a message that its chat had drawn at the tap. So a reply that names a row made after the hold was written after the hold. The held reply's own recovery post, the message that `show_current` posted for its hold, is such a row by construction, and it is taken by its identity as well, its digest being the one in its name (C8.3): `sha256(event + "\n" + context)[:16]` over the held turn's event and the message's words (`shown_digest`). That carries one case, a turn held with no moment on record, which a later connect gives one from the store (`give_moments`), the time of its recovery post's own row or a later one, so that the row is then not later than the moment. A later message, the message shown for a later hold and the answer to a reply made since are taken by the moment alone, whether or not a recovery post was ever made. The question must besides be counted, and stand after the held reply's place and before this turn's own row; those are asked as before and prove nothing. No native request is weighed, no place on Discord's clock, and no time of the reply's own. Nothing made before the hold proves the order. Never the opening, though a move posted it again in the thread since (C8.3, "A discussion moved to a thread"): the opening that a move posted meets the rule after a hold with nothing typed, and after a hold that followed a send it does not, so a reply under it is held, handed over at once or late. Never another hold's earlier shown message, though it was posted after the held reply's row was made. Never a later message or an answer that the session made before the hold, under whatever native request, a question made under a new request while the send was on its way among them. And never a question that Discord took after the hold where its own row is older, as a Discord turn's answer whose post Discord took late: a place on Discord's clock is not the order in which the chat could draw. The two stamps are taken by two processes, each before its own write: a row stamped in the instant of the hold is not later, and is refused; and the moment is never earlier than the newest `created` that a row of the discussion carried when the turn was held, so that a clock set back between a row's making and the hold lets no older row through. Where the held reply has no moment on record nothing proves the order, and a reply is held whatever it names, until a later connect gives the turn its moment, which need not be the next. The moments are given in bounded batches: 50 turns to a transaction and at most 200 turns to a connect, the newest holds first, the rest left to the connects after it, and none at a connect that finds the store's write lock held. The worker connects every few seconds, so a backlog drains by itself; until a discussion's held turn has been reached, a reply from the inbox in that discussion is held with nothing typed, and it is typed when sent again once the turn has its moment. The reply's own row proves nothing: the gateway makes it at the end of its undo hold, and the web client may keep a reply in its outbox for ten minutes, so a row made after a post may have been written before it. A reply that names no question of the surface, `other` or a post that is not counted, is held under this reason after such a hold, not under `NOT_THIS_DISCUSSION`. A reply that was in the queue when that send failed, written beside the held one or while it waited, is held, in the pass that holds the first or whenever it is handed over, and is never put to the message shown for that hold, though that message repeats what it names, since the held reply may yet reach the session, which would then take both. A reply written after that message under the name of an earlier one, the opening or an answer that the message repeats, is held as well, and held again when sent again, since nothing tells it from one written before. Until a message made after the hold is named the inbox stays closed for that discussion, and a reply is made under the recovery post in Discord, or in the pane. The gateway's part of the rule is in two places: the message shown for a hold after a send always joins the chat, so that the app can name it, the allowance for a message that repeats N binding nothing by itself after such a hold (C8.3); and a capture that the client did not name never names a shown message (C3.4, C7.3). After a hold before which nothing was typed (`not-sent`) this is not asked: a reply that waited behind the held one is bound to the shown message that repeats what it names, and typed. Neither the 20 s rule nor `NOT_IN_INBOX` applies to such a turn: a chat that ends with a later message, or with one shown after a hold, names it, and the reply is bound to it. With `attention_only` on, `question_posts` at the conductor's 6f71f03 counts a post by its receipts in the discussion's present channel alone, and gives no standing to an opening or an answer for which no receipt was ever made. So after a move (C8.3, "A discussion moved to a thread") a `shown` that names a message of the old channel which was not posted again names no question of the surface, and the turn is held `not-sent`, nothing typed (the coordinator's ruling of 2026-11-16): the session's current message is then shown in the thread, joins the chat, and Send again under it is bound. And the opening of a thread's discussion without a thread is no question while the setting is on, so that a reply under it is held too, and `INBOX_NO_SURFACE` stands. Whether the answer to a turn of the inbox's given in the main channel, which has no receipt and counts by `turn_answers`, is still a question after a move is for the director's line as composed on 6f71f03 to say; the gateway shows the message that follows such a hold either way (C8.3). The names are as above, and the gateway hands over the same ones.
  - **A turn handed over with nothing**, by a copy that does not carry the handover or from a write that held no capture, goes by the rule that needs none. It is bound to the surface's newest question that stood before its row was made, and an opening or an answer counts only once it has stood 20 s before that (`INBOX_SHOWN_AFTER`: the gateway's longest hold, its tick and slack), the stand-in for what such a turn does not say. A reply handed over sooner is put to the question before, which the native check refuses once the session has moved past it, and a first reply within 20 s of the opening is bound to nothing: each is held `not-sent`, nothing typed. So is a reply whose question is a message that Discord alone holds and the chat does not end with (`NOT_IN_INBOX`). And after a hold that followed a send, in a surface that takes replies, it is put to nothing (`bind_reply` at 01a6eb0): where a reply of the discussion was held after a send before it, such a reply is held `not-sent` (`NOT_SHOWN`), from then on and whatever the newest question is. It names no question, and its row is made whenever it is handed over, so nothing proves that it was written after the hold and not before it, while the held reply may yet reach the session. An answer that the session has made since proves nothing for it either: a reply with no name is bound to whatever is newest when it is handed over, not to what the chat showed when it was written, and the 20 s are a margin that a late handover breaks, not a proof. The cost falls on a gateway copy without the handover alone: with it the gateway hands every reply over with a name, a body with no naming of the client's as `other` (C3.4), and such a turn goes by the rule above.
  - **Either way**, a reply whose words the session already holds as another turn's send is held `not-sent` (`ANOTHER_TURNS_SEND`). The gateway reads each of these holds as `held_unsent`, `Held: nothing sent` (C11.4), with Send again (C2.2), which retries the same discussion as a new turn of it, and goes by the direct route only where the chat ends, at that tap, with a message that the director does not hold (C3.4, CC-75). Sent again, a turn hands over what the chat shows at that tap: one held as superseded is bound and typed once John has the later message before him and, in a surface that takes replies, a question of the surface stands newer than the held reply's own place, as the answer to a turn that it waited behind does at once and as the session's current message does once it is posted after the hold (until then it is held again, `NOT_SHOWN`), and after a hold that followed a send only where the message that it names at that tap was made after that hold, as the recovery post is, which the app can name once it has joined the chat (C8.3), and one whose chat still ends with a post of another discussion, or with a post of its own that the director does not count, is held again. Sent again with nothing handed over, a reply held as too early is bound and typed with its question once the 20 s have passed, and one whose question is still not in the inbox is held again.
  - **One hold is accepted and not built around** (the coordinator's ruling of 2026-11-14). The chat shows a Discord turn's answer from the moment its row holds it (C8.3), and the director counts that answer only once its outcome post is done, so a reply written from the inbox under it in between is held once, `NOT_THIS_DISCUSSION`, and is bound when it is sent again after that post is done.
  - **What the gateway logs** (the coordinator's ruling of 2026-11-14, for John to confirm). When the delivery of a message of John's changes to `held_unsent` because the director held its turn before its send, `hold` `not-sent`, and the write's row is marked as handed over (C3.4), the gateway logs one line for it, `handover.held`, once for a message, with the fields `chat`, `message`, `discussion` and `kind`: the chat's id, the message's id, the turn's discussion, and the kind as the write's row keeps it from the capture (C3.4), so that nothing is read again for it: `another_discussion`, where the name it handed over is a post of another discussion than the turn's; `own_discussion`, where the name is a post of the turn's own discussion, which the director held as superseded or for another of the causes that hold a reply before its send; and, where it handed over `other`, why it named no question of the director's: `none`, for a `null`, for a chat that held no agent message, or for a capture without the client's naming in a chat whose newest agent message was one shown after a hold; `unknown`, for an id of no agent message of the chat; `not_newest`, for a message that the director does not hold and that was the chat's newest no longer; `unnamed`, for a director's message whose name the pattern refuses; `not_directors`, only for a message accepted while the copy lacked the handover and submitted once it carried it; and `other`, for a row accepted before 2026-11-15, which kept none of these apart. It logs ids and the kind alone: no word of John's or of the session's, and nothing of the hold's reason, which it does not read. The line counts the director's holds alone (CC-75): a reply that the direct route carried was handed over to no one, and is logged no such line, whatever became of it. So the log counts how often a reply from the inbox was held because what its chat showed was a question that the director had moved past or holds in another discussion, or was no message that a reply could be put to.
- **The 30-minute expiry** (`:362-363`) skips app turns, and the hour (`:405-406`) counts from `sent_at` for every turn.
- **Readiness** is C3.8's Busy rule, R2's `source_busy` (`director/direct_threads.py` at 38a1822): a busy session is working; one whose only background work is a shell, a monitor or a watcher is idle.

### 8.5 The steward text: S2, S3 and `text_version` (§12.3; CC-40)

**S3.**
- The relay label becomes `pane, Discord or app, not distinguishable`, in the DECISION post's `by:` line (`steward/CLAUDE.md:332`) and in DECISIONS.md's `<who>` (`:393`).
- `steward/CLAUDE.md` gains a version line, directly under its title (`:1`), alone on its line: `Text version: 1`. The first text with S2 and S3 is version 1; each later change to the steward's text under rollout decision 69 adds one. The text that brings S1 and S4 is one change, and version 2 (C8.11).
- Section 13's first step (`:477`) gains: after re-reading this file, merge `text_version`, the number on that line as a JSON integer, into `steward-state.json`, the way every other key is merged (`:406`).

**S2.** An answer to a closed question gets exactly one line as the turn's final text, and nothing is relayed:

```
closed <q-id> D-<n>, nothing applied
```

It sits beside the existing receipt, `applied <q-id> <letter> at <HH:MM>Z` (`:335`).

**What the gateway reads:**
- `~/.local/share/agent-deck/conductor/<steward>/steward-state.json`, read-only, whenever its mtime changes; on a parse error it keeps the last good read.
- A steward is ready for answers when `text_version` is an integer of 1 or more (a string of digits is accepted too), `closed` is absent, and its own `CLAUDE.md` in `~/.local/share/agent-deck/conductor/<steward>/`, read through its link, carries a `Text version:` line of 1 or more (`text_ok`, C3.2; a file that cannot be read leaves `steward-state.json` to decide). Otherwise its options carry the gate's reason (C1.7).
- The steward's matched reply (§7.5), against `^applied ([a-z0-9-]+-[0-9]+) ([A-Z]|drop) at ([0-2][0-9]:[0-5][0-9])Z$` and `^closed ([a-z0-9-]+-[0-9]+) (D-[0-9]+), nothing applied$`.
- DECISIONS.md lines `D-<n> <UTC> <q-id> <letter> <option text> | by: <who> | post: <id> | mail: <id>` (`:390`). John's are both `by: John, in my session (pane or Discord, not distinguishable)`, the old label, and `by: John, in my session (pane, Discord or app, not distinguishable)`. `by: steward default` is a default, and `by: <worker>, asserted` a worker's.
- For the fleet (C3.7): STATUS's one line, `<UTC> tick=<min> open=<n> active=<n> waiting-john=<n> last-post=<UTC> doorbell=<ok|missing>`, as the scanner reads it, its keys in any order; TOPIC.md's heading, which names the channel, its `## Purpose` text and its `## Members` table; DIGEST.md, only on request (C3.7); and steward-state.json's `paused` (S4, below). A file that is missing or cannot be read reads as empty; a STATUS out of its form reads as none.
- The question records under `questions/` (S1, C8.11), each read again when its stamp moves.

**S4.** `pause` writes `paused` into steward-state.json, merged as every other key: the UTC stamp `date -u +%Y%m%dT%H%M%SZ` of the pause; `resume` removes the key. The gateway reads `paused` as a steward's stamp or as an ISO 8601 time that names its zone, shows the steward Paused while the key holds one (C3.8), and shows nothing when the key is absent or holds anything else. The change is agent-mail's, to its steward text, and lands only on John's word; until it does, no steward writes `paused`, and a paused steward reads Idle or Stale.

In the steward's text S4 is three changes, which land with S1 as version 2: the `pause`, `resume` row of section 9's controls says what each writes; `paused` joins section 11's list of steward-state.json's keys; and section 3's reset for a new topic removes `paused` with the closed topic's other keys, so that a new topic never begins Paused. A steward that comes back to a fresh context reads the key with the rest of steward-state.json (section 13), and stays paused while it is there.

### 8.6 What the gateway types into a session: the direct route (§6.4, §7.4)

The gateway's direct route, which C1.2 and C2.2 name `conductor` after the conductors and stewards it first served, carries the chat of every session of the catalog, hera's and the remotes', that the director has not bound to a discussion (§7.4 step 6; CC-45), and, in a session that the director has bound, John's reply under a message that the director does not hold (C3.4, CC-75). It types John's messages, a No, then chat's text where the router did not type it (C3.3), Send again's text (C3.4) and the label of a declared poll's chosen option (C8.12), and to a steward the lines of its grammar.

To a steward, one message at a time (the send below), in the grammar of `steward/CLAUDE.md:296-319`:

| Operation | Text typed |
|---|---|
| answer | `<q-id> <LETTER>` |
| answer with a condition | `<q-id> <LETTER> <condition>`, the condition on one line |
| `more`, `drop` | `<q-id> more`, `<q-id> drop` |
| digest | `digest` |
| undo | `D-<n> undo` |

**The send**, for every session alike, one send at a time to each session, under the lock that every executor shares: `agent-deck session send --json --no-tag --message-file - --no-wait --require-input-prompt -- <session id>`, the text on stdin, and for a remote's session `agent-deck remote <name> session send --json --no-tag --message-file - --no-wait --require-input-prompt -- <session id>`, `<name>` the remote that lists it (§7.4 step 7), with `--` before the id (SEC-10). Before agent-deck is called, the session is read again in the catalog, which must list it, on the host the chat was accepted for, neither stopped nor in error, and for a conductor's or a steward's chat as that conductor's own session; its identity is taken through the launcher's `identity` and a transcript baseline through its `transcript` (`snapshot`), both kept with the send. A session that the catalog shows stopped takes nothing, and the message is `session_stopped` (`Session stopped {time}; your message was not sent`); one that fails any other of these takes nothing, `held_unsent`, and the message reads C11.4's first `held_unsent` line, `Held: nothing sent`. `--no-wait` types the text at once, as the director's worker sends, and `--require-input-prompt` refuses before anything is typed when no input prompt shows, with one exception that agent-deck 1.16.38 makes: a Claude session whose turn is running and whose composer is empty takes the text, since Claude queues a submitted line for the end of its turn (`busyInputCapabilities`, `busyComposerRefusal`). The text counts as sent when agent-deck exits 0 and its reply says `success: true`, `tagged: false` and either `submitted: true` or `delivery: queued`, since a tagged line counts as a peer's; a `queued` send is `sent` with the line `Queued; the session is working` (C11.4), and its reply is polled from the baseline as any sent message's. It is Not sent only on positive evidence that nothing was typed, as agent-deck's own queue worker reads its refusals: an error reply, `success: false`, whose `delivery` is `composer_blocked`, `target_busy` or `acceptance_refused`, which agent-deck gives before its first batch of keys; a `menu_open` refusal whose error ends `no keys typed`; an exit of 2 with agent-deck's error on stdout, naming its code and no `delivery`, as for a session it cannot find; and an agent-deck that could not be started. Any other outcome is uncertain: a tagged line, a `delivery` of `delivered`, `typed_not_submitted`, `pane_gone` or `line_too_long`, any other `menu_open`, a value the gateway does not know, an exit of 2 with no reply, a crash, a timeout. Of the reply the gateway reads only `success`, `submitted`, `tagged`, `delivery`, `error` and `code`. Nothing is sent again.

**One writer at a time** (CC-75; John's decision of 2026-11-15 as the coordinator built it). The direct route types into a session that a discussion binds only while the discussion's own writer, the director's worker, has nothing unsettled there. The check is made at the send, under the session's lock, which the gateway's submit to R2 takes too, once the identity and the baseline are taken and just before agent-deck is called, for every sender of the direct route alike: a message, a Send again, a No, then chat's text and a declared poll's label. It holds with or without the handover (C8.9): the marker decides which of John's replies go by the direct route (C3.4), not this check, since the other senders type into a bound session under a copy without it too, and the director's reading of bare words is older than the handover. The session is one that a discussion binds where the chat that the gateway holds for it has a `binding` (C1.2); for a chat that binds none nothing is read and nothing changes. The gateway then reads the discussion store, in one read (C8.3), and types nothing while any turn of the session's discussions is `received`, `submitting` or `waiting`, a Discord turn's as much as the inbox's, nor while a message of John's that the gateway carries to one of them is in its hold, `sending` or `saved` and that read does not show its turn yet, nor where the store cannot be read. The send is then refused before its baseline is kept, its record's code `turn_unsettled`; John's message is `held_unsent`, `Held: nothing sent`, with Send again, and a declared poll's answer is `Not sent`, its item back in its run (C8.12). Why: the director's native check takes bare words that reach the transcript while a turn of his waits for that turn's own send, so that a reply of John's would be recorded as delivered that was never typed; and a line that reaches the transcript while a turn waits for its reply holds that turn (C8.4; both are right for words that John types in the pane himself). The other order is not held: a turn submitted to R2 while a send of the direct route's waits for its reply is saved as any turn, and where it carries the very words of that send the director may take the send for it; accepted, since holding the submit would refuse every answer to the director's own question for as long as the session works on John's direct reply.

**What a message reads when nothing was typed** (C2.2, C11.4). agent-deck's refusals before its first batch of keys leave the message `held_unsent`, with Send again, and its line follows what each says (`cmd/agent-deck/session_send_prompt_guard.go`, `refusal`; `session_cmd.go`, the `delivery` constants). A `menu_open` refusal whose error ends `no keys typed` (a picker or a permission dialog holds the keyboard) reads `Not sent: a menu or a draft is open in the session`. A `composer_blocked` refusal whose error ends `input prompt unavailable; no keys typed` (no input prompt shows: the session is working, as a busy Codex, Pi or shell session is) reads `Not sent: the session is working`. Any other `composer_blocked` (a draft in the composer, `composer is occupied or unreadable; existing draft preserved`, or a composer that cannot be read) reads `Not sent: a menu or a draft is open in the session`. `target_busy` (another send held agent-deck's send lock for that session) and `acceptance_refused` (a Codex turn's acceptance could not be established) read `Not sent: the session is working`. The gateway reads `error` for `composer_blocked` as it does for `menu_open`, and nothing else of it. An exit of 2 that names a code and no `delivery`, and an agent-deck that could not be started, leave the message `refused`, `Not sent`. Send again (C3.4) is John's act; the gateway never sends a refused text again by itself.

**The grammar check on chat text to a steward**, case-insensitive, failing closed:
- Text matching `^\s*[a-z0-9-]+-[0-9]+\s+(?:[a-z](?:\s.*)?|more|drop)\s*$`, `^\s*digest\s*$` or `^\s*rate\s+(?:[a-z0-9-]+-[0-9]+|d-[0-9]+)\s+(?:useful|noise)\s*$` gets 422 `use_answer_bar`, and so does text that a reader may take for such an answer: a q-id and its letter, `more` or `drop` with any run of characters that are neither letters nor digits between them and after the word (`nix-4: a`, `nix-4 (a)`, `nix-4 A, please`, `**nix-4** a`), `digest` with punctuation after it, and a `rate` line with any run of characters that are neither letters nor digits between its words and only such a run after them (`rate **nix-4** useful`, ``rate `D-3` noise``, `rate nix-4 useful.`).
- Text with a line whose first word is a control (`channel`, `purpose`, `members`, `add`, `drop` followed by a name, `pause`, `resume`, `close`, or `d-<n> undo`) needs `confirm` naming it, with the effect line of C11.6; a control's word is read out of the emphasis or code that wraps it (`**D-4** undo`, `**drop** pi`), `drop` and `d-<n>` past the punctuation that may follow them (`drop: pi`, `D-4: undo`), and a drop's name out of a balanced wrapper only where the wrapper holds something, so that `drop *` names `*`.
- The control check and the answer patterns are matched against each line of the text, not only the first: as it stands, past the marks it may begin with (a list's, a quote's, a heading's, emphasis, an opening quotation mark or bracket) and without the emphasis, quotation mark or bracket that closes it (`“nix-4 a”`, `(nix-4 a)`, `"pause"`), and past an addressee that may begin it (`<name>:` or `@name`, as the bridge reads a conductor's name).
- Anything else goes as an instruction.

### 8.7 Running R1, R2, R6 and R8 from the approved copy (§12.1; CC-39)

The gateway runs a copy of the six modules taken from git objects at the commit John approved, under the conductor venv: `discord_qna.py`, `notify_discord.py`, `direct_threads.py`, `thread_transcript.py`, `monitor_sessions.py` and `pi_goal_context.py`, and with them `command_judge.py`, `turn_reader.py` and `heartbeat_wake.py` wherever the approved commit holds them, since J7's `discord_qna.py` imports the first, A15's `monitor_sessions.py` the second and AR1's `direct_threads.py` (041c845) the third. The hashes cover every file of the copy, and a review's `files` lists them all (C3.2). A copy approved before one of the three joined them, whose record lacks that file though its commit holds it, stays the copy it was: its hashes cover the files it holds, and a review shows the file whole, as one the copy lacks (C3.2), whatever the commits since changed of it, so that an approval of the head, which takes the file into the copy, is of text that the review showed, and the phone's is refused, `review_altered`, while the sanitizer alters that text (C3.5). Each module finds its data beside itself: `discord_qna.py:18-19`, `direct_threads.py:17-18`, `monitor_sessions.py:30-32`. So the launcher imports the copy and repoints only the data constants at the live director directory, leaving every `ROOT` and `CWD` (code) at the copy:

| Constant | Live path |
|---|---|
| `monitor_sessions.STATE`, `monitor_sessions.LOG` | `director/state.json`, `director/task-log.md` |
| `discord_qna.DB`, `discord_qna.TASK_LOG` (R1's new constant) | `director/discord-qna.sqlite3`, `director/task-log.md` |
| `direct_threads.DB` | `director/direct-threads.sqlite3` |
| `command_judge.JUDGMENT_LOG`, where the copy holds `command_judge.py` (J7's, `command_judge.py:52`, which `record()` appends to) | `director/command-judgments.log` |

The launcher's command lines, one per subcommand:

```
<conductor>/venv/bin/python3 -I -B <gateway>/launcher.py --code <copy>/director --data <conductor>/director <subcommand>
```

Each subcommand takes at most one JSON object on stdin and writes one on stdout:

| Subcommand | Where | What it runs, and what it prints |
|---|---|---|
| `router` | everywhere | R1, R6 and R8: `discord_qna.main()` (C8.2, C8.8) |
| `discussion-submit` | everywhere | R2: `direct_threads.submit_main()` (C8.4) |
| `transcript` | everywhere | stdin `{"identity", "request"}`: `direct_threads.transcript(identity, request)`, the `snapshot`, `poll`, `question` and `reply` ops of `thread_transcript.py`; a ValueError gives `{"outcome": "held", "reason": <its first 300 characters>}` |
| `identity` | everywhere | stdin `{"where", "session"}`, `session` naming the session by its row's `id`: `direct_threads.identity_for(where, row)`, `row` the session's whole row as agent-deck lists it now, hera's or the remote's; a session the listing lacks, or a listing that fails, ends it with no stdout |
| `schema` | everywhere | the tables and columns of both stores as the copy's own `connect()` makes them, in scratch stores |
| `probe` | everywhere, read-only | the data constants as pointed, and the router store's question ids |
| `capabilities` | everywhere, read-only | which of R1, R2, R6 and R8 the copy carries, and whether its R2 takes the handover, by its six markers (C8.9): `{"r1": <bool>, "r2": <bool>, "r6": <bool>, "r8": <bool>, "no_then_chat": <bool>, "handover": <bool>}`, `r8` for R8's one-time answers, `no_then_chat` for its `no-then-chat` op and `handover` for `shown` at `submit` (C8.4); it reads no store |
| `init-stores` | development only | both stores made, empty, by the copy's own `connect()` |
| `dev-register` | development only | stdin `{"where", "session", "text", "question"}`: the copy's `discord_qna.register`, called as the scanner calls it; `{"question_id"}`, `null` when it registered none |
| `dev-bind` | development only | stdin `{"where", "identity", "context", "request"}`, and where a main-channel surface is wanted `"surface"` and `"human"` beside them: the copy's `direct_threads.save`. With no `surface`, or with `thread`, the discussion is then marked `active` with no thread and its `created` put 60 s before now where it is later, since the director's line holds a reply from the inbox that is handed over with nothing as not sent while the opening it follows has stood under 20 s (C8.4) and `save` opens a discussion now; one opened earlier keeps its time. With `surface` `channel`, which needs `human`, a request, the call is `save(where, identity, context, None, request_key=request, human=human, kind="channel")`, and the copy's own `publish` then posts the opening through the stand-in (below) and leaves the discussion `active`, its `created` as `save` made it. Where `save` names a discussion whose surface is not `channel`, a thread's, as it names the session's own from a bind without `surface` for the same words and request, `channel` ends, exit 1, before any publish, since the copy's `publish` of such a discussion would try to make its thread. `{"discussion_id"}`; a `surface` that is neither, a `channel` without `human`, and a save or a publish that fails end it, exit 1, with nothing on stdout |
| `dev-later` | development only | stdin `{"where", "identity", "context", "request", "human"}`: a later message under a request that has a main-channel surface, saved as the scanner's registration saves one and published as its delivery publishes it. Where a discussion of `where` and `identity` whose surface is `channel` stands under `human`, as its surface's request or as the request of one of its turns, it runs the copy's `direct_threads.save(where, identity, context, None, request_key=request, human=human)`, and then the copy's `publish` of the discussion that `save` named, which posts the message through the stand-in (below) under its receipts; `{"discussion_id", "digest"}`, `discussion_id` the discussion that `save` named and `digest` that of the row of `surface_messages` whose `discussion` is that one and whose `context` is the given one, read after `save`, `null` where no such row stands, the words being the opening's own or a turn's own answer. Where `save` names a discussion whose surface is not `channel`, as its match of a turn's answer or of an opening's words may, it ends, exit 1, with nothing on stdout, before any publish. Where no such discussion stands it ends, exit 1, with nothing on stdout and nothing written, so that it never opens a discussion; and where the store is not there it makes none. It ends so too, before anything of the copy is called, where `request` or `human` is not a non-empty text, since the copy's `save` looks for a surface under `human` only where it is given both names and opens a discussion otherwise |
| `dev-scan` | development only | the scanner's stand-in, one pass: stdin `{"questions": [{"where", "session", "text", "question", "kind"}], "sessions": {<where>: <id>}}`, `kind` C1.2's page kind and `sessions` every session the pass monitors, asking or not, each `where` with its agent-deck id; a `question` entry may also carry `discussion_id`, 24 lowercase hex, the discussion whose own message the question is, which the pass writes on that question's entry beside `question_id`, as the scanner's page of a discussion's message carries one (C8.3); any other value ends it, exit 1, before any question is registered; each question whose `kind` is `question` is offered to the copy's `discord_qna.register` as the scanner offers it; then `monitor_sessions.STATE` is read, its `last_full_monitor_pass` key replaced with the pass and every other key kept, and the whole file written by a temporary file and a rename. The pass is written as the scanner writes one and as `readers.scanstate` reads it (§8.2): its `timestamp` and `completed_at`, the second in a later second than the registration of any question the copy registered, at most a second on, as the scanner's pass runs on after it registers, so that the pass which registers a permission dialog is one that completed after its row was made (§4.3 rows 6 to 8); `local` among its hosts and no host failed; `session_ids` mapping the `where` of every monitored session, asking or not, to its agent-deck id, `sessions`' and each question's own, so that C10.1's `hosts_ok` and the locations a pass read with no question there are in development what they are in production; and one entry per question in its section: a `question` in `questions` as `{"where", "question"}`, with `question_id` for a registered one; a `stall` in `stalled_sessions` as `{"where"}`; a `steward` in `steward_alerts` as `{"where", "kind": "steward", "detail"}`, its detail the given `question`; a `held` in `held_keys` as `{"where", "key": "Continue", "detail", "since"}` and in `recovery_holds` under `<where>\|Continue` as `{"reason", "since"}`, its reason the given `question`, its detail that reason followed by `; answer or recover it in the session.`, and its `since` the one that the pass before it holds for that slot with that reason, else this pass's `timestamp` (C8.10); an `error` in `errors` as `{"where", "error"}`, its error the given `question`. It prints `{"question_ids": [<id or null>, …], "at": <timestamp>}`. A `kind` that is none of these, `sessions` that are no such map, or a STATE that is no JSON object ends it, exit 1, with nothing on stdout and STATE as it was |
| `dev-tick` | development only | the discussion worker's stand-in: the copy's `direct_threads.tick()` once, its posts, as that of the session's current message after a hold (C8.4), going to the stand-in (below); `{}` |

- The development subcommands are refused, exit 3 with nothing on stdout and nothing of the copy imported, for a `--data` inside the live conductor, `~/.local/share/agent-deck/conductor` by whatever name. They run only under the development gateway's launch environment, whose `PATH` reaches agent-deck's development stand-in first and whose tmux variables name the fixture fleet's own server, so that no key reaches a live session; a loop of the development fleet's own runs `dev-scan` and `dev-tick`, every 60 s and every 5 s, and the production gateway has no scan or tick of its own (§7.4 step 3).
- **Discord is stood in for every development subcommand** (the coordinator's ruling of 2026-11-14; CC-74), so that the copy's own `save`, `publish`, `post` and `show_current` run in development as they run live, their receipts written to the fleet's own store, and nothing of John's Discord is read or reached. It is a requirement with a test of its own: under a development subcommand, the launcher's process opens no socket and reads no line of John's Discord settings, `~/.config/agent-deck/config.toml`.
  - Before anything of the copy is imported, the launcher makes every opening of a socket in its process fail with an `OSError`, and `urllib.request.urlopen` raise an `OSError`.
  - It replaces three things of the copy, in two steps, so that the settings are stood in for a copy that reads them as it is imported too (fail closed). It imports the copy's `notify_discord` itself, where the copy holds it, first of all the copy's modules, and at once, before `monitor_sessions`, `discord_qna` and `direct_threads` are imported, replaces two things of it. `notify_discord.CONFIG`, the path of that file, which `notify_discord` also reads by itself, is pointed at a path inside `--data` that names no file. `notify_discord.settings`, by which the copy's modules read those settings, is replaced by a function that returns the fixed settings `{"channel_id": "100", "user_id": "200", "guild_id": "300", "bot_token": "development"}`. Then, after the import of the other modules and before the subcommand's function runs, `direct_threads.api` is replaced by a function of its signature that reaches nothing. The import of `notify_discord` itself must read nothing, as it reads nothing at the dialog commits, and the test that runs the real copy under a recorder shows it of each.
  - That `api` answers `POST /channels/<id>/messages` with `{"id": "<id>"}`, the id a text of digits made as Discord makes one from the time now, the milliseconds since 1420070400000 shifted left 22 bits, with the count of the process's posts in the low bits, so that each is greater than the one before and stands on the clock by which the director places a post (C8.4). It answers `GET /users/@me` with `{"id": "400"}` and `GET` of a channel's messages with `[]`. Any other call raises `ValueError`, so that no thread is made in development. It keeps nothing: the copy's own rows are the record.
  - The subcommands that run everywhere are not stood in, in development or in production.
- The launcher puts `--code` first on `sys.path`, imports `monitor_sessions`, `discord_qna` and `direct_threads`, and `command_judge` where the copy holds it, sets the constants (`point_data_at`), and calls the subcommand's function, `discord_qna.main()` or `direct_threads.submit_main()` among them. A copy whose `direct_threads` has no `submit_main`, approved before R2 landed, ends `discussion-submit` with exit 4, nothing on stdout and stdin unread; the gateway refuses the message Not sent, no turn looked for, the call's record naming the reason `copy_lacks_r2` and its log `discussion.copy_lacks_r2`.
- It writes no bytecode into the copy: `-B`, and `sys.dont_write_bytecode` set before it imports the copy, so that nothing stands beside the copy's files but what the approved commit's hashes cover, and no cached `.pyc` is imported in place of a source the hashes checked.
- R1, R2, R6 and R8 must derive no data path from `ROOT` or `CWD` anywhere else on these paths. The code they read beside themselves stays the copy's: `pi_goal_context.py` (`discord_qna.py:505`) and `thread_transcript.py` (`direct_threads.py:61`). `heartbeat_wake.py` names its own state, lock and log beside itself (`heartbeat_wake.py:62-64`), which the launcher leaves where they point and nothing on these paths reads or writes: `direct_threads.py` calls its `unready` alone, which reads only what it is given, agent-deck's showing of the session.
- The test of §18 proves that the copy and the live scanner read and write one store.

### 8.8 R6 and R8: text, chat and one-time answers on R1's path (§6.9, §4.3 rows 7 and 8; CC-47)

R6 and R8 extend R1's app path in `discord_qna.answer_app`, called by the same `router` subcommand under the same 90 s timeout, with one JSON object on stdin and one on stdout. The policy path stays as it is, and the Discord path but for one refusal: on a three-row dialog whose stored No reads exactly `No`, Discord's `3` is refused before any key (`This No may need text typed at the session, which this path cannot check; answer it in the session or the app. No input sent.`), since that path's reader cannot tell an input row from a select row (C8.1).

**Stdin** adds two keys to C8.2's:
- `op`: `answer` (R1's, and the meaning of a missing `op`), `text` (R6, a Reply), `chat` (R6, Chat on a menu) or `no-then-chat` (R8, Chat on a permission dialog).
- `body`: John's text for `text` and `no-then-chat`, the gateway's sanitized text, one line of 1 to 2,000 characters with no line break, tab or other control character, no space at either end and no two spaces in a row: the gateway trims the text's ends and makes each run of spaces one before the hold (C3.3), and the receipt and the history show the text so sent; `null` for `answer` and `chat`. A `body` that would draw exactly as its field does when empty has not its shape either: `Type something.` for `text`, and for `no-then-chat` the No row's placeholder words, `and tell Claude what to do differently`, with ` (esc)` after them or without. The router refuses it `bad_request`, as it refuses a lone surrogate; the gateway refuses such a text at the call, 422 `placeholder_text` (C3.3), so that none reaches the router.

R1's step 2 checks both: an `op` that the copy's `APP_OPS` does not hold (The markers, below), an explicit `null` among them, or a non-null `body` with `answer` or `chat`, is `bad_request`.

`text` is the number of the row the op chooses, as for an answer, and `expected_label` that row's label exactly as the snapshot's `options` hold it, which R1's label rule compares (C8.2). `message` is `app:<device>:text:<message_id>` for `text`, and `app:<device>:chat:<message_id>` for `chat` and `no-then-chat`, the `message_id` of the Reply or of the held Chat (C3.3).

```json
{"principal": "app", "op": "text", "question_id": "2b3b5c56de32", "text": "4", "expected_label": "Type something.",
 "body": "Rename the columns only; keep the index as it is.",
 "message": "app:7c1e2b9a40d3:text:8d3e1f2a-5b6c-4d7e-9f80-1a2b3c4d5e6f", "signature": {…}}
{"principal": "app", "op": "chat", "question_id": "2b3b5c56de32", "text": "5", "expected_label": "Chat about this",
 "body": null, "message": "app:7c1e2b9a40d3:chat:5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c", "signature": {…}}
{"principal": "app", "op": "no-then-chat", "question_id": "4e7a1c9b0d2f", "text": "3",
 "expected_label": "No, and tell Claude what to do differently (esc)",
 "body": "Run only the fast tests: pytest -q -m 'not slow'.",
 "message": "app:7c1e2b9a40d3:chat:5a9c2e7b-3d1f-4a6e-8b0c-9d2e4f6a8b1c", "signature": {…}}
```

**What each op does.** R1's steps 1 to 6 and 9 to 11 run for every op unchanged: the shapes, the row, the replay, `publishing`, `pending`, `Live.validate()` with AR1's `box_open` after it, and with it the corrected line's `box_card` and `pane_in_mode` (C8.2), the fingerprint and the claim. Steps 7 and 8 and the keys differ:
- **`answer`**, on a `command_permission` snapshot that marks `one_time` (R8): `text` must be `one_time.yes` or `one_time.no`, else `invalid_choice`, and an `expected_label` of the always-allow row, one that, normalized as C8.2 normalizes a label, begins `Yes, and don't ask again`, as every label of J7's `PERSISTENT_CHOICE` does, is refused `always_allow` before any key. The arrows from one row to the next re-read the pane before each key, as R1's `_submit` does, with J7's countdown guard, so that moving from Yes to No passes row 2 one read at a time. Enter goes only when the last read shows the selection on the chosen row and that row's label is no always-allow row's by the same rule; otherwise no Enter, and the status is `unconfirmed`. On any other snapshot, `answer` is R1's.
- **`text`** (R6): the snapshot's `escapes.text` must equal `text` and its label `expected_label`, else `no_text_path`; `body` must have its shape, else `bad_request`. After the claim, the router moves to that row, re-reading the pane before each key, types `body` literally (`send-keys -l`), and re-reads the row: its draft must show `body`, the two equal once every space is removed from both, so that a field which wraps the text at a space or inside a word verifies at any pane width, and no other difference does. A verified draft gets Enter, and the outcome is R1's: `recorded`, `awaiting_confirmation` or `unconfirmed`. A draft that does not verify gets no Enter and no `submissions` row: that row, whose `question` is its primary key, is written only after the draft verifies, just before Enter. Nothing is entered, and nothing is tried again. The router clears the draft with one key (`C-u`), sent only after a read that proves the same form with the selection on the row it typed into, and only while that row holds text. When the field then reads empty, the status is `refused` with `draft_mismatch`, and the row goes back to `pending` by `UPDATE questions SET status='pending', reply=NULL, result=NULL WHERE id=? AND reply=? AND status='submitting'`, with its own `message`, so that the question can still be answered. The spent `message` is recorded in the task log, and the gateway never sends it again (C3.1: a new Reply has a new `message_id`). When no read proves the form, the key fails or the field cannot be read empty, no further key goes: the status is `unconfirmed` with `draft_mismatch`, and the row is left `unconfirmed`.
- **`chat`** (R6): the snapshot's `escapes.chat` must equal `text` and its label `expected_label`, else `no_text_path`. After the claim, the router moves to that row, re-reading before each key, and presses Enter; the outcome is R1's. Nothing is bound: the conversation goes on in the session's chat by the gateway's direct route (C3.3).
- **`no-then-chat`** (R8): the snapshot must be `command_permission` with `one_time`, and `text` must be `one_time.no`, else `invalid_choice`; `expected_label` as for `answer`, `always_allow` included; `body` must have its shape, else `bad_request`. After the claim the router moves to the No row under `answer`'s guard. The router decides at each call, from its own reads, whether the dialog takes text on that row: the row is an input row when it read exactly `No` while the selection was elsewhere and reads `No, and tell Claude what to do differently` once in focus (C8.1). There the router types `body` and verifies it as `text` does, `draft_mismatch` included, then presses Enter, and `body_typed` is `true`. On any other No row it presses Enter with nothing typed, a plain No, and `body_typed` is `false`: the gateway then sends `body` by the direct route (C3.3).

**Stdout** is C8.2's with two keys added: `op`, the request's when it is one of the four, `answer` when the request had none and `null` for any other, and `body_typed`, `true` or `false` for `no-then-chat`, and `null` for the other ops, for a replay, and for `routing_failed`. The task-log line adds `"op"` beside `"principal"`, and never `body`. The gateway reads `body_typed` only as a boolean and only for `no-then-chat`, anything else as unknown. It takes a reply whose `op` is not the one it sent, a missing `op` reading as `answer`, as from a copy that ignores `op`, as a call that told nothing (C8.2's `error` row, settled from the row), recording the call's reason `op_mismatch` and logging `router.bug`. None of `no_text_path`, `draft_mismatch` and `always_allow` counts toward pausing the session's answers (§13.9), and neither does `box_open` for any op.

**A dialog about to expire** (C8.1). Every key of `answer`, `text` and `no-then-chat` on a `command_permission` snapshot goes under the countdown guard. A `no-then-chat` whose dialog shows 15 s or less on its timer before `body` would be typed is `expired` with nothing typed; one whose timer runs down after the typing gets no Enter and no clearing key, the draft left for Claude's own deny. Either way `status` is `expired`, `reason` `null` and `body_typed` `false`, and the gateway settles it as C8.2's `expired` row: the receipt `refused`, `not_sent`, the item closed `resolved_elsewhere`, `question_gone`. No message of John's is written and nothing goes by the direct route; his text stays on the item's answer, and the app puts it back in its sheet as after any refused receipt. The session's chat takes his messages again as soon as the item has closed (C3.3).

**John's text stays off the row, the log and Discord** (C1.6, SEC-13, §7.4 rule 5). No part of `body` is written to the row's `result`, to `task-log.md`, to stdout's `response`, or to anything that `sync_statuses()` posts: for `text`, `chat` and `no-then-chat`, `response` and `result` are fixed text that names the row and its number only (`Q:<id>: typed reply in <n>. …`, `Q:<id>: chose <n>. …`), and the row's `snapshot` and `reply` hold no `body` either.

| `status` | `reason` | Receipt (`state`, `code`) | Item (`state`, `reason`) and mark |
|---|---|---|---|
| as C8.2 | as C8.2 | as C8.2 | as C8.2; `recorded` closes the item `answered`, reason `answered_text` for `text` and `answered_chat` for `chat` and `no-then-chat` (C1.5) |
| `refused` | `no_text_path` (the form no longer offers that row) | `refused`, code `changed` (C11.2's line) | `refused`, reason `refused`; `marks.rereading` true; logged `router.bug` |
| `refused` | `draft_mismatch` | `refused`, code `draft_mismatch` (`Not sent: the typed text did not match; nothing entered`) | back to `open` in its run, reason `null`, since its row is `pending` again |
| `unconfirmed` | `draft_mismatch` | `unconfirmed`, no code (C11.2's `⚠ Unconfirmed: check the pane`) | `uncertain`, never retried |
| `refused` | `always_allow` | `refused`, code `not_sent` (`Not sent`) | `refused`, reason `refused`; an alarm in the gateway's log (`router.bug`): the gateway never serves that row |
| `refused` | `box_card` (C8.2: the question is a box's own card, its box not drawn in the pane) | `refused`, code `box_open` (C11.2's line) | back to `open` in its run, reason `null`, since its row is `pending` still; no mark, no alarm, not counted |
| `refused` | `pane_in_mode` (C8.2: the pane is in a tmux mode at the answer's read) | `refused`, code `not_sent` (`Not sent`) | back to `open` in its run, reason `null`, since its row is `pending` still; no mark, no alarm, not counted |

**A Reply or a held Chat settled from the row.** Wherever the gateway settles a Reply or a held Chat from the router's row rather than from R6's or R8's stdout (withdrawal's rule 1, the settle at a start, a call that told nothing), the item closes with the reason of the answer's `path`: `text` gives `answered_text`, and `chat` gives `answered_chat`, its second text, `Answered {key}, then chat`, for a `no-then-chat`, `{key}` the No's option key; never `answered` with the escape row's number. The key is the number of the row that the router chose: the `text` of the payload it was sent, made from the row read when the hold fell due, and at a settle from the row the option that the row keyed; where neither names one, the reason reads `Continued in the chat`. The router keeps a `no-then-chat`'s `body_typed` with its row: from its unsettled line on, the row's `result` holds the words `with typed text` exactly when R8 typed `body` into the dialog and pressed Enter. A `no-then-chat` so settled `recorded` takes `body_typed` `true` from such a row of its own `message`; any other has no `body_typed` the gateway can tell, and John's message is written `held_uncertain`, never `held_unsent`, and never sent again by the gateway itself (C3.3).

**The markers.** The copy's `discord_qna` defines `APP_OPS`, a tuple of the op names its `answer_app` takes: `("answer", "text", "chat")` with R6, and `"no-then-chat"` added by R8's own later commit, once the director's capture of the No row confirms its drawing. A copy with no `APP_OPS` takes `answer` alone. The gateway sends an op only to a copy whose `APP_OPS` holds it (C8.9). R8's one-time answers, a `one_time` dialog's Yes and No by op `answer`, are marked apart, by `discord_qna.APP_ONE_TIME` being `True`, so that a copy may carry them without `no-then-chat`, as the director's landing candidate does.

### 8.9 What the approved copy carries (§12.1; CC-48)

The gateway learns which of R1, R2, R6 and R8 the approved copy carries, and whether its R2 takes the handover of what the chat showed, from six markers in the copy, R8's two parts each by its own, by the launcher's `capabilities` (C8.7), never from its commit's message or its date:
- `r1`: `discord_qna` defines `app_main`;
- `r2`: `direct_threads` defines `submit_main`;
- `r6`: `discord_qna.APP_OPS` holds `text` and `chat`;
- `r8`: `discord_qna.APP_ONE_TIME` is `True`, R8's one-time answers: a `one_time` dialog's one-time Yes and No served as options and answered by op `answer` (C1.2);
- `no_then_chat`: `discord_qna.APP_OPS` holds `no-then-chat`, R8's Chat on a permission dialog (C1.2's `chat` via `no-then-chat`, C8.8).
- `handover`: `direct_threads.APP_HANDOVER` is `True`, R2's `shown` at `submit` and its binding by what the chat showed (C8.4).

The launcher prints exactly these six keys, each a boolean, and anything else reads as none. `handover` is read by itself, as each of the others is, and without `r2` nothing is handed over, since no turn is submitted to a copy without R2; the two stand in one file of the copy, so a copy carries `handover` only with `r2`. `r8` and `no_then_chat` are read each without the other, since the director's landing candidate carries the first alone. An `APP_OPS` that is no tuple, list or set of names, a text among them, marks neither `r6` nor `no_then_chat`.

It reads them when a copy is approved and at each start, keeps them with the approved commit, and shows them in the health snapshot (C10.1). A copy whose capabilities cannot be read carries none, so that the gateway fails closed: a read that failed, the launcher not started, timed out, exiting otherwise than 0, or printing anything but the object of these six booleans, is recorded as none and marked unread in the copy's record (`capabilities_unread`), and the gateway makes it again, no more often than once a minute, until one read succeeds for the approved commit, so that a launcher's passing failure at a start or at an approval does not hold every card in the pane until the next start. A read that found no marker is a reading, and is not made again. A record kept under other keys than these six, as one kept before `no_then_chat` or before `handover` was a marker of its own, carries none too, until the next start reads the copy again. The escapes of C1.2 follow them: a card whose route the copy lacks keeps `Needs the pane for now`, and its permission dialog keeps `marks.needs_pane`. With `r1` false, every `qna:` card's options are disabled with `Needs the pane for now`, and the card is marked `needs_pane`. With `r2` false, a chat whose route is `discussion` takes no text (422 `needs_pane`). With `r8` true and `no_then_chat` false, a permission dialog's one-time Yes and No are answered in the app and its `chat` stays disabled. With `handover` false, the gateway hands nothing over at `discussion-submit`, C8.4's three keys alone, and shows no later message and no message after a hold in a chat (C8.3); with it true it does both, and nothing else follows the marker. The call-time checks stay as they are behind these: C8.2's `copy_lacks_r1` and C8.7's exit 4 for R2.

### 8.10 The scanner's pass result: its pages and its held keys (§8.2; CC-68)

The gateway reads `director/state.json` when its stamp moves, read-only (§12.2 item 1), and makes its pages from the pass result, `last_full_monitor_pass`, as the scanner's `deliver_attention` builds its items from it, in its order: the `questions`, the `stalled_sessions`, the `steward_alerts`, the `held_keys`, then the `errors`, less the one error the scanner drops, a `session status is error` that a `Continue` of the same pass recovered. Each page is keyed as the scanner keys it: the SHA-256, in hex, of `json.dumps([identity, item], sort_keys=True)`, with Python's default separators and ASCII escapes, `identity` the pass's `session_ids` entry for the item's `where`, else the empty string. A question that carries an `observation_id` is keyed by its `where`, `kind` and `observation_id` alone. So a page that Discord took and the app's item are one, under one key (§4.9).

With `[conductor.discord] attention_only` on (the conductor's 6f71f03), `deliver_attention` posts nothing for a question that no card and no discussion binds, nor for a stall, a stale steward line, a held key or an error, and records each in the pass instead: `attention_only` `true`, `deferred_questions` and `deferred_notifications`, none of which the gateway reads. The sections above are as they were, so the gateway's pages are the same pages under the same keys; such a page then has no receipt in `attention_delivery`, and the daily reconciliation counts it as `app_only` (C10.1), which raises nothing.

**A held key** is a key that the scanner was about to type into a session by itself and withheld: a Continue under John's directive, a Continue scheduled for a limit's reset, or its recovery from an error it knows, kept back because the session's composer or a live menu holds input, or for another reason that it names.
- The scanner records each hold in the pass result's `recovery_holds`, an object keyed `<where>|<key>`, the `where` ending at the first bar, whose values are `{"reason", "since"}`, with `"settling": true` while a pane read just after a key may not yet have redrawn. `since` is the hold's start as the scanner wrote it, a local time with no zone. A hold keeps its `since` from pass to pass, through the passes that did not read the pane too, until it ends or its reason changes.
- A hold that pages is also an entry of the pass's `held_keys`, `{"where", "key", "detail", "since"}`, in each pass that finds it: not a hold that is still settling, and not one of a session under John's no-page directive. Its `detail` is the hold's `reason` followed by `; answer or recover it in the session.`

**What the gateway reads.**
- `held_keys` is read as the scanner reads it, a missing key as none. A `held_keys` that is no list of objects, or an entry whose `where`, `detail` or `since` is not text, makes the pass unreadable, as any section out of its form does, and the last good view stands.
- The page of an entry is the page of the item `{"where", "kind": "held", "detail", "since"}`, the entry's `key` left out, which is what `deliver_attention` hashes. `since` is hashed as the text it is, and is never parsed for the key.
- `recovery_holds` is read with a missing key as none. A pass whose `recovery_holds` is no object, or holds an entry that is no object with text `reason` and `since`, clears no held page, since a hold that cannot be read is no evidence that it ended (C1.8); the rest of that pass is read as usual.

**The item.** A held page is a `page:` item and a notice, as a stall's or an error's is: its id `page:` and the first 32 hex of its key, `native.kind` `held`, `native.dedupe_key` the key, `native.location` the `where`, its `ask` the `detail` as served (C0.4), its asker the session whose location the `where` is or lies under, and its `since` the time the gateway first read the page.
- It blocks nothing, is never time-sensitive and never notifies, and it makes no session Needs you or Stale (C3.8): the question or the dialog that holds the composer, where the session has one, is an item of its own.
- Its Chat is its session's, as any notice's (C1.2), and it leaves the stream by Mark read as any notice does.
- Each hold is one page. Its start is in its key, so the same hold through ten passes is one item, and a later hold of the same key is another.
- A held page that Discord confirmed is a receipt of kind `held` in `attention_delivery`, and the daily reconciliation matches it to the app's item by its key, as any page's (C10.1).

**What clears it** is rule 6 (C1.8): a new pass that read the page's location cleanly, that does not list the page among its `held_keys`, and none of whose `recovery_holds` entries is the page's hold. An entry `<where>|<key>` with `{"reason", "since"}` is the hold of the page whose key is that of `{"where": <where>, "kind": "held", "detail": <reason> + "; answer or recover it in the session.", "since": <since>}` under the pass's identity for that `where`. So the page stands while its hold does: through the passes that carry the hold without reading the pane, through those that find it and do not page it, and whether or not `held_keys` lists it. A page that the pass lists stands whatever its `recovery_holds` say: the scanner's own listing is the evidence that the hold stands, so that a `detail` or a `since` written otherwise in the two places clears nothing. When it is cleared, the notice leaves as `cleared`, with C1.5's `Hold ended {time}`. A pass that did not read the location cleanly clears nothing, and neither does one whose host could not be listed, nor one whose `recovery_holds` is out of its form (above).

### 8.11 S1: the steward's question record (§4.4, §12.3; CC-69, CC-70)

A steward that has read S1 keeps one record for each question it carries to John: `questions/<q-id>.json` in its own directory, `~/.local/share/agent-deck/conductor/<steward>/`. The record holds, in the steward's own words, what its detail above the line holds: never a peer's subject or body. The pane line, its template and its cap, the 4-hour re-page, the detail above the line, the grammar and the relays stay as they are (§3.2, decision 89): the line is still the page, and the record adds to it.

**When the steward writes it.** In the turn that opens the question, in the closing Bash call that writes STATUS: the record is written whole to `questions/.<q-id>.json.tmp` and renamed into place, so that a reader never meets half of one. It is rewritten the same way, in that turn's closing call, in the turn in which its line changes to the 4-hour form, so that `line` is always the pane's line as printed; in a turn that changes anything else the record states; and in the turn that closes the question, with `state` `closed` and `closed` filled. A record is never removed singly.

**Across topics** (the coordinator's ruling). Q-ids begin again at 1 for each topic, so section 3's reset for a new topic, which sets `next_q` to 1, also removes every file under `questions/`. The gateway reads a record only while steward-state.json gives `topic_since` and the record's `opened` is at or after it, as it reads DECISIONS.md's lines (C8.5): a record opened before the topic began is another topic's and is passed over.

**The record** is one JSON object of exactly these seventeen keys, in UTF-8, at most 16 KiB. A stamp is a steward's, `YYYYMMDDTHHMMSSZ`, and names a real time. One that C0.3 cannot carry, before 1970 or past 9998, is still valid: a default's `at` so stamped gives the item no deadline, as agent-mail's last-post stamp is read (C3.7), and `opened` is only ever compared with the topic's start. "One line" is text with no line break, no tab and no other control character.

| Key | Type | Bounds |
|---|---|---|
| `v` | integer | `1` |
| `q` | string | the q-id (C0.5), and the file's name less `.json` |
| `steward` | string | the steward's session title: `conductor-` and its directory's name |
| `channel` | string | the topic's channel without its `+` (C0.5) |
| `opened` | string | the stamp of the turn that opened the question, taken just before that turn's closing call, so a few seconds before its STATUS stamp and never earlier than `topic_since` |
| `line` | string | the question line exactly as the pane shows it now, one line of at most 120 characters, which reads as question `q`'s line by section 9's template, `Q <q-id>: <text>: A <x>, B <y>?` or its `still open 4h` form |
| `ask` | string | the line's `<text>`, one line of 1 to 300 characters, equal to the line's own once each run of white space is one space, with nothing trimmed from either: an `ask` with a space at an end is not the line's |
| `options` | array | 2 to 4 objects, each exactly `{"letter", "text", "consequence"}`: `letter` runs `A`, `B`, `C`, `D` from `A` in order, as the line's letters do; `text` is the line's words for that letter, one line of 1 to 300 characters, compared as `ask` is; `consequence` is what choosing it brings about, one line of 1 to 300 characters, or `null` |
| `recommended` | string or null | the letter the steward recommends, one of `options`' letters |
| `default` | object or null | what the steward does alone: exactly `{"letter", "kind", "at"}`: `kind` is `hold`, `wait` or `skip`; `letter` is the option the default amounts to, one of `options`' letters, or `null`; `at` is the deadline's stamp, or `null` |
| `blocks` | array | the slugs of the Items rows that wait on the answer: 0 to 20 strings, each 1 to 64 characters with no white space and no bar |
| `protected` | boolean | the question's answer authorizes a protected action (steward/WORKER.md's list) |
| `time_sensitive` | boolean | `true` only when the steward states that the question is time-sensitive (§4.5) |
| `asked_by` | string or null | the worker whose question it carries, by its agent-mail name: 1 to 64 characters with no white space and no bar; or `null` when the steward itself asks |
| `refs` | array | 0 to 10 ids of the posts and mails the question rests on, each 1 to 128 characters with no white space |
| `state` | string | `open` or `closed` |
| `closed` | object or null | `null` while `state` is `open`; else exactly `{"at", "how", "letter", "decision"}`: `at` a stamp; `how` `john`, `default` or `drop`; `letter` the option applied, one of `options`' letters, or `null` for a drop and for a default that amounts to no option; `decision` the `D-<n>` of its DECISIONS.md line |

```json
{"v": 1, "q": "nix-4", "steward": "conductor-nix-steward", "channel": "nix-config",
 "opened": "20261112T221100Z",
 "line": "Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable?",
 "ask": "pin nixpkgs to 24.11",
 "options": [{"letter": "A", "text": "pin", "consequence": "hosts rebuild once and stay on 24.11"},
             {"letter": "B", "text": "follow unstable", "consequence": "a rebuild each week on every host"}],
 "recommended": "A",
 "default": {"letter": null, "kind": "hold", "at": "20261113T170000Z"},
 "blocks": ["hera-rollout", "clio-rollout"], "protected": false, "time_sensitive": false,
 "asked_by": "nix-1", "refs": ["20261112T220412Z-nix-1-4f2a"],
 "state": "open", "closed": null}
```

**How the gateway reads it** (the coordinator's ruling: strictly, and failing back).
- It reads at most 64 files of `questions/` whose names are a q-id and `.json`, each when its stamp moves, with the steward's other files (C8.5), and passes over every other name, the temporary ones among them. A file that is no regular file, or larger than 16 KiB, is malformed. A regular file that cannot be opened or read, for its permissions, an I/O error or its going since the listing, is no record and no malformed one: nothing is logged, no stamp is kept of it, and the next scan reads it again.
- It validates field by field: the seventeen keys and no other, each of its type and within its bounds, `q` the file's own, `steward` its directory's, the `line` a line of question `q`, `ask` and each option's `letter` and `text` the line's own, `recommended` and a default's `letter` among the letters, `closed` `null` exactly while `state` is `open`.
- **A record that is missing, malformed, another topic's or `closed` fills nothing.** The question's item is then the one made without it, from its ledger row, its line and the steward's last response, as before S1. One bad field sets the whole record aside, and no part of a malformed record is used.
- It logs `steward.record_malformed` with the steward, the q-id that the file's name gives and the name of the first field that failed, once for each stamp of the file. Nothing a record says is logged: no value of any field, and no name of a key that the record chose.
- **The field named is always one of a fixed list, never a name read from the file:** `file` (no regular file, too large, not UTF-8); `json` (not one JSON object); `keys` (a key missing, a key outside the seventeen, whose name is not logged, or one of the record's own keys given twice); or the first of the seventeen keys, in the table's order, whose value fails. A failure inside `options`, `default` or `closed`, a key given twice there among them, is logged as that key, and a check of one key against another, or against the file's name, its directory or the line, as the key checked.

**What the record fills, and what stays the ledger's.** A record never makes an item and never closes one. A steward question exists by its Questions row with rung `john`, or by its paged line, and leaves by DECISIONS.md, its row and its topic (C1.8's rule 4). On the item of an open question, a valid record of the current topic fills these, and nothing else:

| Item field | From the record | The ledger's, the line's or the detail's part |
|---|---|---|
| each option's `description` | its `consequence` | none: without a record it is `null` |
| each option's `recommended` | `true` for the letter that `recommended` names, and for no option when it is `null` | with a valid record, the steward's detail is not read for a recommendation |
| `blocking` | `{"value": true, "how": "steward-record", "blocks": <the number of slugs>}` when `blocks` names any | else the Items rows that name the q-id, `steward-items`, as before |
| `time_sensitive` | `{"value": true, "how": "steward-record"}` when `time_sensitive` is `true` | none |
| `risk` | `protected` `true` raises a routine floor to `protected`, rule `steward-protected` | the row's `protected` cell sets the floor; the record never lowers it, and a cell that cannot be parsed stays `steward-protection-unparsed` (§4.6) |
| `deadline`, `default` | only where the row's `default by` cell gives neither words nor a stamp: `deadline` from `default.at`, and `default` `{"text": <kind>, "by_text": <at as HH:MMZ>}`, `by_text` `null` without an `at` | the row's `default by` cell first, as written, since the steward acts by its ledger |
| `ask`, the options' keys and labels, `marks.still_open` | from `line`, where neither the scanner's current page nor the steward's last response holds the question's line, and before the line that the stored item already shows | the current page's line, else the last response's; after the record's, the line that the stored item shows |

- `v`, `q`, `steward`, `channel`, `opened`, `asked_by`, `refs`, `state`, `closed` and a default's `letter` fill no field of the item. `opened` places the record in its topic, and `line` joins it to its page.
- The item's `since`, its context, its asker, its gate on S2 and S3 (C8.5) and its lifecycle are as they were.
- The display digest covers the ask and the options' keys and labels (C5.1), so a record changes it only where the record's `line` gives an item options that it had none of.

**The text version.** S1 and S4 (C8.5) are one change to `steward/CLAUDE.md` and its version 2. A steward has read S1 when its steward-state.json holds a `text_version` of 2 or more and its own CLAUDE.md a `Text version:` line of 2 or more, by C8.5's mechanism. Answers still need version 1 alone. The gateway reads whatever valid record it finds, since a steward that has not read S1 writes none.

**S5.** The helper's self-test pins S1 and S4 in the steward's text, in its `docs` section, with mutants, as it pins the version line: the seventeen keys by name, the sentence that the record is written to a temporary file and renamed in the closing call that writes STATUS, the removal of `questions/` at a new topic, what `pause` and `resume` write, and `Text version: 2`. It pins the text, not what a steward writes: the gateway's validation is the check on that.

**The decision-89 signal** (§16.3; G-21). The line stays the page (decision 89), so the records let the gateway count where that failed, as evidence for John and nothing more. For each steward that has read S1, and each line that the gateway has read in a valid record of the steward's current topic, a question's first line and its 4-hour line each counting as a line:
- **A page of the line** is a page of kind `question` from the steward's own conductor session, `local/conductor-<steward>`, whose detail, its escape sequences removed and its ends trimmed, is the record's `line`.
- **Which lines count.** A line is stored and counted only when the gateway first read it in a record whose `state` is `open`, whose file's stamp was no more than 120 s old at that read, and whose steward had then read S1 (above). A line first met in a closed record, or in an older file, gets no row and is never counted: the gateway was not watching when it was printed, as at its first run with S1 and after any stop, since closed records stay in `questions/` for the whole topic and a line may be on the pane for one turn only.
- **The line is missed** when no pass has paged it 600 s after the gateway first read it in a record, and a pass that began after that first read has read the steward's location cleanly: it names the steward's session among those it monitored (`session_ids`) and records no error at its location or under it. Until both hold it is undecided. It is judged missed only at a tick that reads its record still `open`: a line whose record closes before it has a page or is judged, as when John answers it in the app before the scanner's next pass, was never the scanner's to miss, and is counted no more, its row removed. A tick that does not read the record, its steward's files unread or the record not among them, judges nothing and removes nothing. A line judged missed stays so, and a line with a page keeps its row, whatever becomes of its record.
- **The line is paged twice** when its pages have been read under two or more dedupe keys.
- The store keeps one row for each line that counts, in the table `steward_lines`: the steward, the q-id, the SHA-256 of the line, when the gateway first read it, the dedupe keys of its pages, at most 8, and whether it was judged missed. It keeps no text.
- **It is reported by `agent-inbox report`** (§16.1) and nowhere else, as a section `steward_lines` over the lines first read in the report's days: `{"stewards": <n>, "lines": <n>, "missed": <n>, "paged_twice": <n>, "undecided": <n>}`, and at the terminal the line `Steward lines: {lines} from {stewards} stewards · missed {missed} · paged twice {paged_twice} · undecided {undecided}`. `stewards` is the number of distinct stewards among the rows counted. The report reads the store alone, which keeps no steward's `text_version`: a row of `steward_lines` is written only for a steward that had read S1 when its line was first read, and that is what "has read S1" means in the report. Counts only, as the rest of the report.
- It raises no notice, changes no item, and is in no health snapshot, no event and no log line of its own.

### 8.12 Declared questions: `inbox-declare`, its spool, and what the gateway accepts (§4.4, §12.4 E; CC-71 to CC-73)

A session that is about to ask John something declares the question's shape first, by running `inbox-declare`, and then asks. The command lives in this repository, as `tools/inbox-declare`: one Python script that uses the standard library alone, and that runs from a checkout until nix-config packages it onto the hosts. It writes one record into a spool on the host it runs on, and reaches no network and no gateway. The gateway reads hera's spool. A remote host's spool is read by nobody yet: collecting it is the scanner's, over ssh in its pass, and is not built (§16.6), so a remote session's declaration waits unread and changes nothing.

**The command line.**

```
inbox-declare --ask TEXT [--option 'LETTER|LABEL[|CONSEQUENCE]']... [--recommended LETTER]
              [--blocking] [--deadline N(m|h)] [--default LETTER]
              [--protected] [--risky] [--time-sensitive]
```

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

- It checks its arguments by the record's own bounds (below) before it writes anything.
- **Exit 0**: the record is written, and its one line on stdout is the record's id. **Exit 2**: an argument is missing, repeated where it may not be, or out of its bounds; one line on stderr names it. **Exit 3**: the caller descends from no tmux pane, or tmux or the process table could not be asked, or the session's name is out of the record's bounds; stderr reads `inbox-declare: not in a tmux pane; nothing declared`. **Exit 4**: the spool could not be written, or the account has no home or one that is not an absolute path, with `AGENT_INBOX_DECLARE_DIR` set or not; stderr reads `inbox-declare: cannot write the spool; nothing declared`. On exits 2, 3 and 4 no record is written and no temporary file is left (exit 4 may leave the directories it had made), and the session asks its question all the same. **Exit 1** is a failure the tool did not foresee: one line on stderr that holds nothing of its arguments; a record may stand after it, when only the write of the id failed.
- `--help` prints the flags and exits 0: it asks tmux nothing and writes nothing.
- It prints the ask nowhere, and writes nothing but its record.
- The script runs under the `python3` of its host's PATH, Python 3.9 or later. It keeps its work in two functions, `build_record(argv, tmux_session, now)`, which returns the record or raises for what exit 2 reports, and `write_record(record, spool)`, and runs them only as a program, so that loading the file runs nothing. `dev-fleet declare` (C4.6) loads the file by its path in the checkout, the name having a hyphen and no `.py`, and calls them.

**Whose declaration it is** (SEC-4). The tool takes the caller's identity from its process ancestry and from nothing the caller sets. It asks the tmux server it runs under for every pane's process, `tmux list-panes -a -F '#{pane_pid} #{session_name}'`, walks its own ancestry from its parent upward, and takes the first ancestor that is a pane's process; that pane's session name is the record's `tmux_session`. The `tmux` it runs finds its server as any tmux client in that pane does; the tool itself reads no name, no title and no variable for the session, and it has no flag that names one. With no such ancestor it exits 3.

The gateway then binds the record to the one session of hera's own listing whose `tmux_session` is the record's, by agent-deck's catalog (C3.7). The file's name, its owner and its place prove nothing: any process of John's account on hera can write a record, as it can type into any pane (§13.12). What holds a declaration to its session is the acceptance rule below, the ask word for word in what that session then says.

**The spool.** `~/.local/state/agent-inbox/declarations/` in the caller's home, the user's state directory, made by the tool with mode 0700 when it is missing. The development fleet runs the tool with `AGENT_INBOX_DECLARE_DIR` set to an absolute directory, which then is the spool: the variable moves the file and names no one. The production gateway reads `~/.local/state/agent-inbox/declarations/` and the development gateway `<its state directory>/declarations/` (C4.6); neither path is a key of `gateway.toml`.
- A record is the file `<id>.json`, mode 0600, written whole as `.<id>.json.tmp` in the spool and renamed into place.
- The gateway lists the spool at each engine tick, reads at most 64 files a tick in name order, and passes over every name that is not a lowercase UUID v4 and `.json`, the temporary ones among them. A spool that is missing is an empty one. One that cannot be listed is logged once, `declare.spool_unreadable`, and listed again at the next tick.
- A record that the gateway has judged, accepted or dropped, is removed from the spool by the gateway, and its id is kept in the store, so that a file that could not be removed, or that is written again under the same id, is passed over.

**The record** is one JSON object of exactly these thirteen keys, in UTF-8, followed by one line feed, the file at most 8 KiB. "One line" is text with no line break, no tab and no other control character.

| Key | Type | Bounds |
|---|---|---|
| `v` | integer | `1` |
| `id` | string | a lowercase UUID v4 that the tool makes (C0.5), and the file's name less `.json` |
| `at` | string | C0.3's timestamp: the tool's clock when it wrote the record |
| `tmux_session` | string | the pane's tmux session name: 1 to 128 characters, none of them a control |
| `ask` | string | one line of 1 to 500 characters, not white space alone |
| `options` | array | empty, or 2 to 4 objects, each exactly `{"letter", "label", "consequence"}`: `letter` runs `A`, `B`, `C`, `D` from `A` in order; `label` is one line of 1 to 80 characters with no bar, whose first character that is not white space is neither `!` nor `/`, and no two labels are equal once each run of white space is one space; `consequence` is one line of 1 to 200 characters, or `null` |
| `recommended` | string or null | one of `options`' letters |
| `blocking` | boolean | |
| `deadline` | string or null | C0.3's timestamp, after `at` and at most 7 days after it |
| `default` | string or null | one of `options`' letters; `null` unless `deadline` is given |
| `protected`, `risky`, `time_sensitive` | boolean | |

The record that the design's example writes, `inbox-declare --ask "Push the ingest fix to origin/main now?" --option "A|Push now|CI starts" --option "B|Hold|nothing changes" --recommended A --blocking --deadline 2h --default B --protected`, run at 22:20:05Z:

```json
{"v": 1, "id": "3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", "at": "2026-11-12T22:20:05.412Z",
 "tmux_session": "agentdeck_ares-pipeline_0a1b2c3d",
 "ask": "Push the ingest fix to origin/main now?",
 "options": [{"letter": "A", "label": "Push now", "consequence": "CI starts"},
             {"letter": "B", "label": "Hold", "consequence": "nothing changes"}],
 "recommended": "A", "blocking": true, "deadline": "2026-11-13T00:20:05.412Z", "default": "B",
 "protected": true, "risky": false, "time_sensitive": false}
```

**What the gateway does with a record** (the coordinator's ruling: validated as strictly as a steward's record). Each record ends in exactly one verdict, accepted or dropped, and a dropped one changes nothing.
1. **Validation**, field by field: the thirteen keys and no other, each of its type and within its bounds, `id` the file's own, a regular file of at most 8 KiB. The ask and every label must also pass the sanitizer unchanged (C0.4), since a label is typed as it is shown. Anything else is dropped, `malformed`, with the name of the first field that failed. The field named is always one of a fixed list, never a name read from the file: `file` (no regular file, too large, not UTF-8); `json` (not one JSON object); `keys` (a key missing, or a key outside the thirteen, whose name is not logged); or the first of the thirteen keys, in the table's order, whose value fails, the sanitizer's check among them. A failure inside `options` is logged as `options`, and a check of one key against another, or against the file's name, as the key checked.
2. **Its time.** A record whose `at` is more than 60 s ahead of the gateway's clock, or more than 600 s behind it, is dropped, `expired`, whenever the gateway reads it.
3. **Binding.** While hera's last listing failed, the record waits. Otherwise the listing must hold exactly one session whose `tmux_session` is the record's, not `stopped` and not `archived`: none, or more than one, is dropped, `unbound`. A session that the listing names a conductor's (`conductor_name`), the director's and a steward's among them, takes no declaration, and its record is dropped, `conductor`: a steward asks by its line (C8.11), and a label typed into a steward's pane could read as its grammar (C8.6).
4. **Waiting.** A bound record waits for its session to ask, until those 600 s from its `at` have passed. At most four records of one session wait at once. Records are judged in the order of their `at`, ties by id, whatever the order of their files' names, which are random: when a fifth would wait, the one of the five with the latest `at` is dropped, `too_many`. A record that waits is still its file in the spool, so a restart loses none and counts its 600 s from the same `at`.
5. **The session's next ask decides it**, whichever of these comes first:
   - **A menu.** The first `qna:` card of source `menu` that the gateway registers for the session from a router row whose `created` is at or after the record's `at`. When the card's `ask` holds the declared ask word for word, the card is no multi-question form, and every declared option answers to one of the card's options (below), the declaration decorates that card. Otherwise it is dropped, `not_asked`.
   - **A completed response.** The session's last response, as `agent-deck session output --json` gives it, once its `timestamp` is at or after the record's `at`, confirmed by one `question` read of the session through the launcher (`transcript`, with the identity that the launcher's `identity` gives, C8.7) whose `outcome` is `completed` and whose `body` holds that response, each run of white space made one space in both: agent-deck gives the last text block of a Claude message, and the reader the message whole, all its text blocks. The `timestamp` is read as C3.7's `said_at` is (`catalog.parse_time`): one that is missing or empty, or that names no zone, is no timestamp. When the `body` holds the declared ask word for word, the declaration is accepted: with options as an `ask:` item, with none on the session's chat. Otherwise it is dropped, `not_asked`. A response with no timestamp, a `question` read that is `pending` or `held`, a launcher that failed, and a `body` that does not hold the response that `session output` gave each prove nothing: the record waits and is read again, the response at each tick by its `--if-version`, the `question` read at most once in 10 s for a session.
   - **More than one record.** When one response or one card would accept more than one waiting record of a session, as when the same ask was declared twice, the one with the latest `at`, ties the greater id, is accepted, and the others are dropped, `not_asked`.

**Word for word.** Both texts pass the sanitizer (C0.4), and each is then read as the director's own binding of a prose question reads it (`direct_threads.prose_text`): an inline link `[text](address)` becomes its text; every `**`, `__` and backtick is removed; every run of white space, line breaks among it, becomes one space; and the ends are trimmed. The ask appears word for word when what is left of it is not empty and stands, character for character, within what is left of the other text. Nothing else is folded: not case, not punctuation, not a single `*` or `_`. The gateway cannot load the director's function where it shapes, so it keeps its own, which as code is `re.sub(r"\[([^\]\n]+)\]\([^\s)]+\)", r"\1", text)`, then every `**`, `__` and backtick removed, then `" ".join(text.split())`: a link's text holds no `]` and no line break, and its address ends at white space or `)`. The gateway's tests hold its function to a table of vectors, each with the result that the director's `prose_text` gives for it.

**Beside a native menu: the card is decorated** (the coordinator's ruling). A declaration that a menu's card answers makes no second item. It adds what it declares to the `qna:` card, whose id, source, ask, options, escapes, router row and display digest stay the card's own:
- **How an option answers to the card's.** A declared option answers to the card's option when the two labels are equal after C8.2's normalization: each run of white space one space, the ends trimmed, one trailing `(Recommended)` removed, and the ends trimmed again. C8.2's prefix clause, which is for a label that the pane wrapped, is not used. Every declared option must answer to one, and no two to the same.
- `shape` is `declared`.
- `time_sensitive` is `{"value": true, "how": "declared"}` when declared, within the cap below.
- `deadline` is the record's, and `default` is `{"text": <the label of the card's option that the declared default answers to>, "by_text": null}`.
- The card's option that the declared `recommended` answers to is marked `recommended`, when the card marks none of its own; a menu's own `(Recommended)` label stands.
- `risk` is raised, never lowered: `protected` sets a floor of `protected`, rule `declared-protected`, else `risky` a floor of `risky`, rule `declared-risky`; a higher level that the card's own rules give stands with its own rule. Where the declared floor and the card's own rules give the same level, the declared rule is named, as a floor's is (C1.2).
- `blocking` stays `{"value": true, "how": "modal", "blocks": null}`: a menu blocks by itself.
- The accepted record is kept in the store with the item and applied at each shaping, while the item's current router row is the one it matched. A record that waits when its card is registered decorates it in that same tick, before the card's notification falls due (C7.8).

**Prose with options: the `ask:` item.** The item is all of this, the store filling `seq`, `rev`, `display_digest` and `tag`:

| Field | Value |
|---|---|
| `id`, `kind`, `source`, `shape` | `ask:<the record's id>`, `poll`, `declared`, `declared` |
| `asker`, `positron` | the bound session's, as any item of that session |
| `since` | the response's `timestamp` |
| `ask` | the declared ask |
| `context`, `context_format` | the response whole, the `question` read's `body`, as `markdown` |
| `options` | one for each declared option: `key` its letter, `label` its label, `description` its consequence, `recommended` for the declared letter, `enabled` `true` |
| `escapes` | `reply`, `more` and `drop` `null`; `chat` the session's chat, unheld, via `discussion` or `conductor` by C1.2's order |
| `blocking` | `{"value": <blocking>, "how": "declared" or null, "blocks": null}` |
| `time_sensitive` | `{"value": true, "how": "declared"}` when declared, within the cap; else `{"value": false, "how": null}` |
| `deadline`, `default` | the record's `deadline`; `{"text": <the default option's label>, "by_text": null}`, or `null` |
| `risk` | C1.2's rules over the ask and the options' labels and descriptions, on the declared floor, as for a card |
| `command`, `fingerprint`, `form`, `chat` | `null` |
| `native` | every field `null` and `discussion_ids` `[]`, until a page joins the item (below) |

Its display digest is C5.1's document as it stands, with `command`, `router` and `binding` `null`. The app shows it as any poll with letters: its row and its notification read `POLL`, its header's status line is a prose card's, `Waiting at a prompt for {age}` with the tool and the group, and its default line follows C7.2's four forms, `Default by {time}: {label}` for a default, `Deadline {time}` for a deadline alone. The gateway applies no default and does nothing when the deadline passes: the session acts, and the item leaves by the evidence below.

A declared poll of two options, as `GET /v1/items/ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14` returns the record above. Only the fields that differ in shape from C1.7's first example are shown.

```json
{
  "id": "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", "kind": "poll", "source": "declared", "shape": "declared",
  "since": "2026-11-12T22:20:09.000Z",
  "ask": "Push the ingest fix to origin/main now?",
  "context": "The fix passes the ingest suite, and main has not moved since I rebased.\n\nPush the ingest fix to origin/main now?",
  "context_format": "markdown",
  "options": [
    {"key": "A", "label": "Push now", "description": "CI starts", "recommended": true, "enabled": true, "disabled_reason": null},
    {"key": "B", "label": "Hold", "description": "nothing changes", "recommended": false, "enabled": true, "disabled_reason": null}
  ],
  "escapes": {"reply": null, "chat": {"enabled": true, "via": "conductor", "reason": null}, "more": null, "drop": null},
  "blocking": {"value": true, "how": "declared", "blocks": null},
  "time_sensitive": {"value": false, "how": null},
  "deadline": "2026-11-13T00:20:05.412Z", "default": {"text": "Hold", "by_text": null},
  "risk": {"level": "protected", "rule": "declared-protected", "context_word": null},
  "command": null, "fingerprint": null,
  "native": {"router_id": null, "router_status": null, "question_index": null, "tool_use_id": null, "steward": null, "q_id": null,
             "discussion_ids": [], "request_id": null, "dedupe_key": null, "location": null, "kind": null},
  "form": null, "chat": null
}
```

**Prose with no options: the session's chat becomes the declared question.** A declaration with no options says that the asker needs John's own words, so it makes no item of its own. Its session's chat, `chat:<session>`, made as `POST /v1/chats` makes one when the store holds none (C3.4), takes the response as the agent's next message: `text` the response whole, the `question` read's `body`, `format` `markdown`, `ask` the declared ask, `at` the response's `timestamp`. The chat is John's turn and in the stream. Where the scanner's page of that question came first and is already the chat's newest agent message (CC-9; "One wait, one row" below says how that page is known), no message is added. The chat item then carries what was declared:
- `shape` `declared`; `blocking` `{"value": <blocking>, "how": "declared" or null, "blocks": null}`; `time_sensitive` as an `ask:` item's; `deadline` the record's; `risk` on the declared floor.
- **This is the one way a chat becomes blocking** (§4.5, §7.3): a session's chat is in the blocking run and counts in the badge only while a declaration with `--blocking` stands on it. A menu or an `ask:` item of its session blocks through its own row, and leaves the chat as it was.
- **When a declared chat notifies** (C7.8). It notifies, with Reply and Done for now (C7.2), while a declaration stands on it that says `--blocking`, at C7.8's `active` or `passive`, or that says `--time-sensitive` within the cap below, at `time-sensitive`. A declaration that says neither notifies nothing.
- **Each declaration that makes a chat notify is an arrival of its own for C7.8**, since a chat is one item for good and an item otherwise notifies once. At that declaration's acceptance the chat counts as first held in the stream as one that notifies, whatever notification it had before: its notification falls due after the 20 s debounce, and for a blocking one the hold for presence, is posted under the chat's tag with new nonces, and takes its place as any arrival of its level does. What the notifier keeps of the chat is set back to waiting in the acceptance's own transaction and is never removed, so that the arrival is judged at the notifier's next step whether or not the acceptance changed the chat, and a close of the chat before that step still finds the card that stood: it is withdrawn, or, closed from that card itself, counted as dealt with (C7.9).
- **What was declared stands while the declared question does.** It ends, and the chat is `derived` again with nothing blocking, nothing time-sensitive and no deadline, when John's next message in the chat is sent, when the agent's next message joins it, when the chat leaves the stream, and when the session's last response is no longer the one that asked (below). The response that asked is not the agent's next message when it reaches the chat a second time by one of the chat's ordinary routes, as the reply that the direct route matches to a send in flight (John's message, or a poll's answer, that the session answered with the declared question) or as a bound chat's discussion turn, or as a later message's or a shown message's row (C8.3): it is the same response when it answers the request that the declaration's `question` read named, where the send's poll named one (C8.7), and else, a row's message among them, when it holds the declared response's words, each run of white space made one space; the direct route stores no second copy of it, and its send's reply is the declared message. The same words in answer to a later request are the agent's next message. Its risk is then the chat's own again, by C1.2's rules for the agent message that is its newest at that moment: the gateway keeps no risk from before a declaration to put back, since a declaration only raises the risk and a kept one could lower it.

**Pinned in the chat as a menu is** (§7.1, §7.3). While its session's chat is on screen, an open `ask:` item is pinned above the composer as an answer bar, the same item as its row, and an answer given there is `path` `screen` (C3.3). The chat itself stays where it was, out of the blocking run, so that one wait makes one row, one count and one notification. John may answer in his own words instead: when a message of his to that session is sent, by either route, each open `ask:` item of the session closes `answered`, with the reason `answered_text`. Open here means in the state `open`, or `held` under a hold still pending, which that close drops (below); an `ask:` item that is `uncertain`, `refused` or marked read is left as it is, for the session's own evidence to close.

**One wait, one row.** While a session has an `ask:` item whose declaration stands, open or marked read, or its chat carries a declaration, the scanner's own sight of the same question makes nothing more. An `ask:` item marked read counts while its declaration stands, so that Mark read holds as for any poll: the question comes back as no chat row at the scanner's next pass, and as one row at its return. An `ask:` item whose declaration has ended counts no longer, whatever its state, one left `uncertain` among them. **A page that came first is that question's** when, at the declaration's acceptance, the chat's newest agent message is a prose question's page (CC-9: its `format` `pane`, kept with its page's location and key) that the gateway first read at or after the `timestamp` of the response that asked. It is known by that time and by being the newest, never by its text, which is the pane's and may be wrapped. Any other newest message is not that question's page: the response is then added to a declared chat as its next message, and an `ask:` item's acceptance leaves the chat as it is, but for the chat whose newest message is the response itself, matched as a send's reply (below).
- A prose question's page at the session's location (CC-9) that is the declared question's own adds no message to the chat and makes no `page:` item. It is known as the page of a question that a matched reply already brought is known to be its reply's (CC-9), by its letters and its window: its letters and digits stand among those of the response that asked, and no pass begun after that response has read the location cleanly and found no question there. Under an `ask:` item, whose context is that response, said at its `since`, the item takes the page's key, its location and the kind `question` in `native`, as a steward question keeps its page's, and the daily reconciliation matches the page to it. Under a declared chat, the page is the declared message's own while that message is the chat's newest from the agent, and it gives the chat its location and key for rule 3 (CC-9). A page of any other question, the session's next among them, which may be paged before the gateway has read the response that asks it, is folded as any prose question's.
- A `qna:` card of source `prose-yesno` that the router registers for the session, from a row created at or after the declared question's `since`, is stored closed, `resolved_elsewhere` with the reason `superseded`, straight into the history; one already open when the declaration is accepted closes the same way, from `open`, `held`, or `refused` in its run, as rule 7 closes a card (C1.8), and one `sending`, `awaiting_confirmation` or `uncertain` is left to its answer.
- A chat whose newest agent message is that question's page (above) when an `ask:` item is accepted leaves the stream as `resolved_elsewhere`, `superseded`. It comes back with the session's next agent message (§7.3).
- A chat whose newest agent message is the response that asked, come to it as the reply that the direct route matched to a send, as when the session answers a message of John's with a declared question that has options, leaves the stream the same way, `resolved_elsewhere`, `superseded`, while the `ask:` item's declaration stands, at the tick's evidence and whichever came first, the reply or the acceptance. The reply stays the chat's message and John's message reads as replied to; the item is the wait's one row. The reply is that response when it answers the request that the declaration's `question` read named, where the send's poll named one (C8.7), and else when it holds the response's words, each run of white space made one space. The chat comes back with the session's next agent message: a reply that the direct route matches, and that says something, brings back a chat that is `superseded`, whatever send it answers, the reply to the item's own label among them. A chat already out of the stream, done for now or answered in the pane, is left where it is, and so is a bound chat whose discussion turn brought the response.

**How a declared question leaves** when John does not answer it in the app. Rule 3 does not apply to an `ask:` item, which leaves by these (C1.8's rule 5):
- **The session moved on.** hera's `session output` for the session is read at each tick with `--if-version`. `content_version` names the size and the time of the transcript's file, not the response: it moves with any record appended, a hook's or a system record that the harness writes after a turn among them, and agent-deck gives none for a Pi session or for a read that did not come from the transcript. So `unchanged` says only that the response stands, and any other answer proves nothing by itself.
  - The gateway then makes one `question` read, as step 5's, at most once in 10 s for a session; where the `session output` read carries no `content_version`, only when its `timestamp` or its content differs from those kept (below), or when it carries no `timestamp`: such a read is never taken as standing by its content alone. That one read serves every declared question of its session in the tick that makes it: the read made for a record that waits (step 5) is the evidence for the session's standing question too, so that a waiting record's reads keep no older question unread.
  - **The response stands** when that read is `completed` with the kept `request_id` and `message_id`. The `session output` read that prompted it is then the one kept, so that the next tick's reads `unchanged` again; of a read with no `content_version` its content's hash and, where it carries one, its own `timestamp` are kept, so that the next such read differs from nothing. That holds for a `question` read made after that `session output` read alone: where the response stands by the read that a waiting record's judging made earlier in the tick, nothing is kept of the `session output` read, which was made after it and may already show the session past the response, so that the next tick's read is not `unchanged` and a `question` read made after it decides. The question's `since` stays the `timestamp` of the response as it was accepted.
  - **The session has moved on** when that read is `pending` or `completed` with another `request_id`, or `completed` with another `message_id`.
  - A `held` read, a failed launcher, a failed `session output` and any other read prove nothing, and the item stays.
  - Once the session has moved on, an `ask:` item leaves as `resolved_elsewhere`, `resolved_in_session` (`Resolved in the session`); a declared chat leaves the stream as `resolved_elsewhere`, `answered_in_pane` (`Answered in the pane`), and comes back with the session's next agent message. Neither leaves so while a send of the gateway's to the session is `sending` or `sent`.
- **The session ended.** hera's current listing no longer holds the session, or holds it `stopped`: `resolved_elsewhere`, `session_ended`.
- **The session asked again.** A later declaration of the same session is accepted, as an `ask:` item or on its chat: each open `ask:` item of the session leaves as `resolved_elsewhere`, `superseded`.
- Mark read, and its return after 4 hours, are as for any poll (C3.3); an `ask:` item that is marked read when its declaration ends stays marked read, and Mark unread does not bring it back (C3.3). For that return (C1.8's rule 8), an `ask:` item is still open at its source while the response that asked is the session's last, no read having shown the session moved on, and hera's listing holds the session, not `stopped`.
- **The winner of an `ask:` item that closed without its own answer** (C3.1). Closed by a message of John's (above): `by` `app` with that message's device, or `by` `ha` with its `via` for a reply from a notification, no choice, `at` the send. A later answer then reads `Already answered on {device name}.`, or `Already answered from a notification.`, and a hold that the close drops reads `Not sent: already answered on {device name}` (C11.0, C11.2). Closed by the session moving on, ending or asking again, no winner is known: `by` `unknown`, no choice, `at` the time of the item's reason. A later answer then reads the line that the vocabulary gives a winner not known, `Already answered in the pane.` (C11.2), and a hold that the close drops is dropped with no winner and reads `Not sent` alone. An item that its own answer's check closed, `refused` with its question gone (the table's `changed` row below), is decided in the same way once no declaration stands on it: a later answer to it, from another device's screen or from the outbox, is 409 `already_answered` with that unknown winner, and nothing is held.

**The answer** (the coordinator's ruling: the direct route). `POST /v1/items/{item_id}/answer` (C3.3) with `choice` a letter. Its checks are the answer call's, in the answer call's own order (C3.1, C3.3). For an `ask:` item they read: the switches, the kill switch, the breaker and the copy's pause of the `conductor` path, then the session's pause and hera's reach; idempotency; 409 `already_answered` for an item held, claimed or decided; the digest; the choice, an enabled option's letter, with `condition` `null`; `swipe` and the outbox refused for a risky or protected item; and last the device's rate. It is held as any answer. After the hold, under the session's lock, one send at a time:
1. The session is read again in hera's catalog, as before any send of the direct route (C8.6): listed, not stopped, not in error.
2. `session output` is read again with `--if-version`. On `unchanged` the response stands. Otherwise one `question` read is made, whatever the 10 s pace and also where the read carries no `content_version` and its `timestamp` and content are those kept, which only the tick takes as standing, and the answer goes on only when the response stands by it, `completed` with the kept `request_id` and `message_id` ("The session moved on", above). A read that shows the session moved on is the response changed, `changed`. Any other read, a `held` or a failed one among them, sends nothing, `not_sent`.
3. The session's identity and a transcript baseline are taken (C8.6), and the option's label is sent as the direct route sends any text: `agent-deck session send --json --no-tag --message-file - --no-wait --require-input-prompt -- <session id>`, the label on stdin, exactly as the item serves it and nothing with it.

| The send | Receipt (`state`, `code`) | Item |
|---|---|---|
| sent: `success: true`, `tagged: false`, `submitted: true` | `recorded` | `answered`, reason `answered` |
| queued: `delivery: queued`, a working Claude session's composer took it for the end of a turn that is not the question's | `uncertain` | `uncertain`, never retried |
| nothing typed, on C8.6's positive evidence; the session failed step 1; or step 2's reads proved nothing | `refused`, `not_sent` (`Not sent`) | back `open` in its run, reason `null` |
| the response changed at step 2 | `refused`, `changed` (`That question changed or was answered locally. No input sent.`) | `refused`, its question gone: out of the stream, reason `refused` (C1.4, C1.5) |
| any other outcome, which may have typed | `uncertain` (`Uncertain: check the session`) | `uncertain`, never retried |

- The label is never sent again, by the gateway or by the app. The receipt's `held` and `sending` lines are an answer's, `Answered {key} · {title} · Undo` and `Sending {key}` (C11.2).
- An answer left `sending` because its send was cut off, by a stop of the gateway, a failure or a cancelled task, is settled as a steward's answer is (§4.7), at the gateway's next start and within the run, at the engine's tick and at once where a notification's task failed, from the direct route's own row of the send and never by a new send: `Not sent`, the item back `open` in its run with its question standing, where that row shows that nothing was typed (no send begun, or one refused); `Uncertain: check the session`, the item `uncertain`, for any other row, a send cut off after its baseline or one that was made and whose outcome was never written among them, since whether the label was typed for the question cannot be known. An answer from a notification that was accepted and never handed to its executor (C7.7), its task cut off or failed before its first write, is `Not sent` the same way: the item goes back `open` in its run, reason `null`, with `marks.returned` as it was and its question standing, as the table's row for nothing typed has it, where a card's item is `refused` in its run.
- The baseline is kept as a row of the direct route, op `answer`, with the label as its prompt, and polled as the route's rows are (C2.2). The session's reply joins the session's chat as the agent's next message when the store holds that chat; no chat is made for it, and the label is no message of John's.
- From a notification, an `answer` nonce on an `ask:` item goes the same way, not held (C7.3), its buttons the letters.
- The audit records the answer as any answer of the app's, and the typed operation spends the device's rate as any answer does (§13.9).
- No refusal of an `ask:` item's answer counts toward a session's pause (`target_paused`), `changed` included: that count is of R1's refusals (C8.2), and the direct route adds none, as a chat message's refusal adds none.

**The cap on time-sensitive declarations** (the coordinator's ruling). At most one open item of a session is time-sensitive by declaration. While an open item of the session, an `ask:` item, a decorated card or its chat, has `time_sensitive.how` `declared`, a further declaration that states it is taken with `time_sensitive` `{"value": false, "how": null}`, everything else of it as declared. So no process can break through John's Focus more than once for one session at a time (§9.6, §13.12).
- **When it is judged.** At the moment a declaration is accepted, against the session's items as the store then holds them, before that acceptance, or that tick's withdrawal, closes any of them.
- **Which items count as open.** An item in the unread stream, and one `held`, `sending` or `awaiting_confirmation`. One marked read does not count, nor one that has left the stream any other way.
- So a declaration that supersedes the session's time-sensitive item, or that is accepted in the tick that finds that item's session moved on, is itself taken without it, and does not ring in that item's place.

**What the gateway keeps and logs.**
- The store's table `declarations` holds one row for each record judged: its `id`, the session, `at`, the verdict (`item`, `card`, `chat` or `dropped`), the reason of a drop, the item it made or decorated, when it was judged, and, for an accepted one, the record itself, which the shaper applies, with what knows the response that asked again: its `timestamp`; the `request_id` and `message_id` that the confirming `question` read gave; and, of the last `session output` read that found it standing, the accepting one at first, its `content_version`, or where it carried none the SHA-256 of its content and, where that differs from the response's own, its `timestamp`. A dropped record's row holds no text. A row is pruned 30 days after its verdict, an accepted one's once its item has closed.
- It logs `declare.accepted` with the id, the session's agent-deck id, the verdict and the names of the fields that the record states (`options`, `recommended`, `blocking`, `deadline`, `default`, `protected`, `risky`, `time_sensitive`); `declare.dropped` with the id, the reason, one of `malformed`, `expired`, `unbound`, `conductor`, `too_many` and `not_asked`, and for `malformed` the name of the field, one of step 1's fixed list and never a name that the record chose; and `declare.capped` with the id and the session's id. It logs nothing else of a record: no ask, no label, no consequence and no tmux session name, in any log or in the audit.
- A waiting record is a file in hera's spool, mode 0600, for at most its 600 s, a Positron session's included; the item it becomes follows C1.6.

**The fleet's instruction text** (F1a, F1b; §4.4). These two paragraphs are the text, word for word. `docs/fleet-question-instructions.md` in this repository holds them and nothing else that binds, for John to hand to nix-config.

> **The shape of a question.** Use your harness's question tool whenever the question has options. Keep the ask to 25 words or fewer, give at most four options of six words or fewer with the recommended one marked, and put the background above the question. Keep that background to a short paragraph of about 60 words; put anything longer in a file you name.

> **Declaring a question.** When you ask John in prose, or your question blocks other work, is time-sensitive, has a deadline after which you will act alone, or authorizes a protected action, run `inbox-declare` just before you ask: give it the ask word for word as you are about to write it, then end your reply with that question. `inbox-declare --help` lists its flags. If the command is missing or fails, ask all the same.

## 9. Refresh and builds (§14.3, §14.4; CC-41, CC-42)

The gateway listens only on the LAN and WireGuard addresses, and the refresh script runs on hera, so they talk through files in `~/.local/share/agent-inbox/` (CC-41). Every file is written to a temporary name and renamed into place, mode 0600.

### 9.1 The approved commit: `builds/approved.json`

The gateway writes it on `POST /v1/builds/approve` or `agent-inbox approve-build`, and the script reads it:

```json
{"v": 1, "commit": "<40 hex>", "approved_at": "<timestamp>", "approved_by": "terminal", "audit_seq": 905}
```

`approved_by` is `terminal` or `device:<id>`.

### 9.2 The request: `refresh/request.json`

The gateway writes it, and the LaunchAgent watches the path (`WatchPaths`) besides running nightly:

```json
{"v": 1, "request_id": "<uuid>", "requested_at": "<timestamp>", "trigger": "device", "device_id": "7c1e2b9a40d3", "device_name": "iPhone"}
```

- `trigger` is `device` (`POST /v1/refresh`), `approval` (a new approved commit) or `manual`.
- The script always builds `approved.json`'s commit.

**Devices, `refresh/devices.json`**, written by hand at setup, maps the gateway's devices to Xcode's:

```json
{"v": 1, "devices": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "udid": "00008150-000A1B2C3D4E5F60"}]}
```

A request names one device; nightly runs take every device that answers on the home Wi-Fi.

### 9.3 The result: `refresh/results/<run_id>.json`

The script writes it; the gateway reads it and moves it to `refresh/results/done/`:

```json
{"v": 1, "run_id": "<uuid>", "request_id": "<uuid or null>", "trigger": "nightly",
 "started_at": "<timestamp>", "finished_at": "<timestamp>", "commit": "<40 hex>",
 "xcode": {"developer_dir": "/Applications/Xcode-27.2.app/Contents/Developer", "version": "27.2", "build": "<build>"},
 "status": "ok",
 "devices": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "udid": "00008150-000A1B2C3D4E5F60",
              "status": "installed", "expires_at": "<timestamp>", "cause": null, "detail": null}]}
```

| Field | Values |
|---|---|
| `trigger` | `nightly`, or the request's own: `device`, `approval`, `manual` |
| `status` | `ok`, `partial`, `failed` |
| a device's `status` | `installed`, `skipped`, `failed` |
| a device's `expires_at` | on every entry: the new build's expiry when `installed`; for `failed` and `skipped`, the expiry `installs.json` holds for that device, else `null` |
| `cause` (§14.3's incidents) | `session_expired`, `device_unpaired`, `tunnel_failed`, `keychain_locked`, `build_failed`, `ppq_unavailable`, `profile_too_short` (under the 6-day floor), `not_on_wifi`, `xcode_mismatch`, `install_failed`, `other` |
| `detail` | the build's last lines, at most 2,000 characters, free of secrets; the gateway sanitizes it before showing it |

A failure raises `pipe:refresh-failed:<n>`: `Refresh failed on hera: {cause} · the {name}'s build expires {date}`. A device's request that no result names within the 2 hours a refresh may run is a failure of that device's refresh too, with the cause `other`, since its own state, `no_result`, is none of the script's causes; the gateway's log names it `refresh.no_result`. The notice's `context` (C1.1) carries the failed device's `detail`, the build's last lines, sanitized and cut to 2,000 characters. A result file over 1 MiB is logged as invalid and skipped unread, and a file whose name begins with a dot is skipped.

### 9.4 What the app reports (CC-42)

- **The commit.** The build embeds the commit it was built from in `Info.plist`, under the key `AIBuildCommit` (40 hex). The script passes it, and a Simulator or development build says `dev`. The app reports it as `build=` on every sync.
- **The expiry.** The app reads `ExpirationDate` from its own `embedded.mobileprovision` and reports it as `profile_expires=`. A Mac build reads it from `Contents/embedded.provisionprofile`, the same envelope, and leaves `profile_expires=` out when it holds no profile, as the Simulator does.
- **The check.** The gateway compares the commit with the approved commits in its audit chain. One that matches none raises `pipe:build-unapproved:<n>`: `Installed build matches no approved commit`. The notice's `context` (C1.1) names the device and the build it reports, `{name} reports build {commit}`, and its `notice_action` is `review-builds`, as the refresh notice's is.
- **A web device** (C6.2; CC-80; the design of 2026-11-16, 5.6 row 10 and 9.3) reports its bundle's id, the `bundle` of the `build.json` it was served with (C0.7), 64 lowercase hex, as `build=` on every sync, and no `profile_expires` (C2.4). Its report is the device's own word, kept as reported and shown as the roster's `build` (C6.5). It is judged by no approval and raises no `build-unapproved`, whatever the id; and C10.1's `builds[]` lists no web device.

## 10. Health and the freshness line (§5.3, §12.10; CC-43)

### 10.1 The health snapshot

It rides in every sync and in `health` stream frames:

```json
{
  "at": "2026-11-07T22:20:05.000Z",
  "gateway": {"env": "prod", "commit": "<40 hex>", "started_at": "<timestamp>"},
  "scanner": {"last_pass_at": "<timestamp>", "last_pass_ok": false, "silent_s": 60, "hosts_ok": ["andoria-08", "hera"], "hosts_failed": ["clio"]},
  "hosts": [{"host": "clio", "reachable": false, "since": "<timestamp>", "open_items": 11, "blocking_items": 9}],
  "sources": {"router_store": "ok", "discussion_store": "ok", "state_json": "ok", "catalog": "ok", "stewards": "ok",
              "channels": "ok", "mail_doctor": "ok", "session_output": "ok"},
  "writes": {"enabled": true, "kill_switch": false, "breaker": {"tripped": false, "since": null, "cause": null}, "paused": []},
  "router_copy": {"commit": "<40 hex>", "approved_at": "<timestamp>", "commits_since": 3, "files_changed": 2, "drift": false,
                  "capabilities": {"r1": true, "r2": true, "r6": true, "r8": true, "no_then_chat": true, "handover": true}},
  "notifier": {"state": "off", "since": null, "sent_today": 0, "limit": 500, "mode": "normal", "device": null, "push": {"state": "off", "devices": 0}},
  "executors": {"router": 0, "discussion": 0, "conductor": 0},
  "builds": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "commit": "<40 hex>", "profile_expires_at": "<timestamp>", "approved": true,
              "last_refresh": {"at": "<timestamp>", "status": "ok", "cause": null}}],
  "reconciliation": {"date": "2026-11-07", "discord_pages": 142, "app_items": 142, "missing": 0, "app_only": 0, "missed_menus": 1},
  "web": {"bundle": "<64 hex>", "origin": "https://inbox.hera.lan"},
  "proxy": "ok"
}
```

| Field | Values |
|---|---|
| `gateway.commit` | the commit of the gateway's code, read once a process (CC-81). The commit is the environment variable `AGENT_INBOX_COMMIT` where it is set and is exactly 40 lowercase hex characters, which a packaged gateway's unit sets, and otherwise the commit that the code's own directory is checked out at, null where git cannot tell; a value set and out of that form is ignored and logged once |
| `scanner.silent_s` | the seconds since the last pass completed, in whole minutes (a multiple of 60, rounded down), so that the stream's `health` frame (C2.4) follows it once a minute, not every second; `null` before any pass |
| `scanner.hosts_ok`, `scanner.hosts_failed` | the hosts the last pass listed and those it could not, each by name; `[]` before any pass. `last_pass_ok` is `true` when `hosts_failed` is empty, `null` before any pass |
| `sources.*` | `ok`, `unreadable`, `locked`, `stale` |
| `sources.channels` | the fleet's topics (C3.7): `unreadable` before the first good read of `agent-mail channels` and while its last run failed, timed out or printed text out of its form; `stale` while its last good read is more than 180 s old; else `ok` |
| `sources.mail_doctor` | hera's mail pause (C3.7): `unreadable` before the first good read of `agent-mail doctor` and while its last run exited other than 0 or 1, timed out or printed neither of its `paused:` forms; `stale` while its last good read is more than 15 minutes old; else `ok` |
| `sources.session_output` | the said lines and last responses (C3.7): `unreadable` while the last three `session output` calls to sessions on hera, made for two sessions or more, all failed (an exit other than 0, or JSON out of form); `ok` once any hera call succeeds, and before any call. A remote session's failed read is not shown in health; its row's said line keeps its cached value and `as_of` |
| `writes.paused[]` | `{path: "router" \| "discussion" \| "conductor", cause: "router_drift", since}`; `conductor` is the direct route's path (C8.6) |
| `router_copy.capabilities` | C8.9's six markers of the approved copy, each `false` while they cannot be read; `r8` is R8's one-time answers and `no_then_chat` its Chat on a permission dialog, so a copy may read `r8` true and `no_then_chat` false, which the health view names `R8 (answers only)` (C11.7); `handover` is R2's handover of what the chat showed (C8.4), which the health view names `Handover`; a device reads a snapshot without `no_then_chat`, or without `handover`, as `false` for that key |
| `notifier.state` | `off`, `ok`, `down`, Home Assistant's own, whatever web push does, whose state is `notifier.push`: `off` while `gateway.toml` holds no configuration for the notifier or the iPhone it names is not an active one (C7.6, C7.7); `down` while an `ha-down` episode is open (C7.9); else `ok` |
| `notifier.since` | Home Assistant's own, as `notifier.state` is: while `down`, the time of the failure that opened the episode (C7.9); else `null` |
| `notifier.sent_today`, `notifier.limit` | the day's count while any carrier is on (C7.8): the notify bodies that Home Assistant accepted since midnight UTC, or, while web push is alone (C7.10), the decisions that a push device accepted, each once; kept across a restart, and 0 while no carrier is on; and 500, the relay's limit for a device in a day |
| `notifier.mode` | `normal`, `summaries` (from 300 in a day), `health_only` (from 450), by `sent_today` (C7.8), the day's while any carrier is on, so that with web push alone it follows the count while `notifier.state` reads `off`; `normal` while no carrier is on |
| `notifier.device` | the name, as C6.5's roster gives it, of the device that `ha_iphone` names, while Home Assistant's path is on; `null` while `gateway.toml` holds no configuration for it, while the key names no device, and while what it names is no active device, a device that is not active or a pairing's name that no active device carries (C7.6, C7.7); under a pairing's name it is the name of the device that is the iPhone now, the newest of its name, read at each snapshot; a browser's Settings shows it, and nothing else of the device is in health |
| `notifier.push` | `{"state", "devices"}`, web push's own (C7.10; CC-91), whatever Home Assistant's state: `devices` is the number of devices that hold a push subscription which has not expired, and `state` is `off` while there is none, `down` while every one of them is in its outage, which is `push-down`'s condition (C7.9), and `ok` otherwise; `{"state": "off", "devices": 0}` while web push is not configured |
| `web` | `null` in `addresses` mode (C0.1); in `loopback` mode `{"bundle": <the bundle's id, or null>, "origin": <text>}` (C0.7; CC-81; the design of 2026-11-16, 5.6 row 11): `bundle` is the id of the bundle that the gateway serves, the `bundle` of its `build.json`, 64 lowercase hex, and `null` where the gateway has no bundle or the bundle no id, as in development while `build.json` is absent or out of its form; `origin` is `gateway.toml`'s. A page learns of an update from a `web.bundle` that is not its own (the design's 9.3) |
| `proxy` | `null` in `addresses` mode; in `loopback` mode `no_forwarded_address` once a production request, other than one that carries a `Sec-Fetch-Site` header and no `Origin` that is `gateway.toml`'s `origin` (C0.7) and one of `/v1/ha/*` (C7.3), has carried no forwarded address, until the next start (C0.7, CC-77), and `ok` otherwise |

`web` and `proxy` are the snapshot's last two keys, in that order (CC-81). The design of 2026-11-16 names `notifier.push` beside them (its 5.6 row 11 and 10.2): it is a key of `notifier`, in the table above (CC-91).

`reconciliation` feeds the history's footer: `Discord pages today: 142 · in the app: 142 · menus not read by the scanner: 1` (§5.4).

### 10.2 The freshness line

Segments in this order, joined by ` · `. The app shows those that apply.

| Segment | From |
|---|---|
| `Live · synced {n} s ago`, or `Offline · last synced {time}` | the device: the stream connected and its last sync |
| `1 alarm`, or `{n} alarms` | the device: its own alarms (§12.9) that John has not acknowledged, of every kind; the health view draws them first |
| `Answers paused on hera` | `writes.enabled` false |
| `Scanner silent {n} min: the stream may be incomplete` | `scanner.silent_s` of 300 or more; none while it is `null` |
| `{host} unreachable {age}` | each `hosts[]` entry with `reachable` false |
| `Notifications down since {time}` | `notifier.state` `down`; `{time}` is `notifier.since` |
| `Notifications limited to summaries: {n} of {limit} today`, or `Notifications limited to health notices: {n} of {limit} today` | `notifier.mode` `summaries` or `health_only`, while `notifier.state` is `ok`; `{n}` is `notifier.sent_today` and `{limit}` `notifier.limit` (CC-66) |
| `Build expires in {n} days` (`Build expires in 1 day` when one), and `Build expired` once it has ended | the device's own profile, 3 days or fewer |
| `{n} to check` | `counts.check` |

A tap on the line opens the health view, which shows the whole snapshot.

**The Fleet's header line** (§10.1, §10.4) is the app's, from the fleet snapshot (C3.7) and the health snapshot, its segments in this order joined by ` · `, those that apply: the freshness line's first segment; `as of {time}` while the snapshot is older than C3.7 allows; `Scanner silent {n} min: the stream may be incomplete`, as the freshness line has it; `{host} {n}` for hera, `{n}` its `listed`; `remotes {n}`, the remotes' `listed` summed; `{host} unreachable {age}` for each host whose `reachable` is false, `{age}` since its `since`; `mail paused on {host}` while hera's `mail_paused` is true; while `sources.mail_doctor` is grey against the snapshot's `at`, or the snapshot is old, it reads `mail paused on {host} as of {time}`, `{time}` from that source's `as_of`, and with `as_of` null it stands as it is; and, for each of the fleet's sources whose state is `unreadable`, its failure line: `channels`, `Topics unreadable: agent-mail channels failed`; `mail_doctor`, `Mail pause unknown: agent-mail doctor failed`; `session_output`, `Last responses unreadable: agent-deck session output failed`. The health view shows the same three lines beside their sources. Each line is C11.10's.

## 11. Vocabulary: the lines the app shows (§12.7; CC-44)

### 11.0 Rules

- Every line is fixed text with `{placeholders}`. The gateway composes the ones it sends (`error.reason`, `receipt.text`, `reason.text`, `delivery.line`, and a fleet session's `reason.text` and `doing`, C3.8 and C11.9), and the app shows them as they stand.
- The app composes only its own device-local lines (C11.7 and C11.10), from the same table.
- `{time}` is `HH:MM` and `{time_s}` is `HH:MM:SS`, 24-hour, in hera's local zone. A steward's times keep its own `HH:MMZ`.
- `{age}` is an age as C11.10 spells it; and in C11.10 each other placeholder is the fleet value of the same name, as it stands.
- The dashboard's device-composed times (`as of`, `said`, `Last response`, `unreachable since`) are in the device's zone, while `reason.text` carries hera's; away from hera's zone the two differ, and this stands until the gateway names its zone.
- `{key}` is an option key, `{default}` a default's words (never for a Positron item), `{host}` a host, `{title}` a session's title as shown, `{n}` a number: in `text_too_long`, the limit that refused the text, 4000 for a message, 2000 for a Reply or a No, then chat's text, and 300 for a condition.
- A winner's line (C11.1's `already_answered`) names a device by the roster's name for it, `{device name}`, and as `another device` when the roster holds none; it leaves out `: {key}` or ` ({key})` when the winner's choice is not known, and for a Reply or a Chat on a menu, which chose no option of the card (C3.1).
- C11.2's `held` line for an item whose title is not shown, a Positron item's (C1.6) or one whose asker has none, leaves out its title: `Answered {key} · Undo`; a Reply's reads `Replied · Undo`, a Chat's `Chat · Undo`, and a No, then chat's `No, then chat · Undo`.
- A Reply's and a held Chat's `sending` receipt has no key to name, and reads `Sending`, C11.4's line.

### 11.1 Refusals

| `code` | Status | Line |
|---|---|---|
| `malformed` | 400 | `Malformed request.` |
| `ha_action` | 400 | `Notification answer refused: its action is not the inbox's.` |
| `signature_missing` | 401 | `Request not signed.` |
| `signature_malformed` | 401 | `Request signature malformed.` |
| `signature_stale` | 401 | `Request refused: this device's clock is off by more than a minute.` |
| `nonce_replayed` | 401 | `Request refused: replayed.` |
| `content_digest_mismatch` | 401 | `Request refused: the body does not match its digest.` |
| `unknown_key` | 401 | `Request refused: unknown key.` |
| `signature_invalid` | 401 | `Request refused: bad signature.` |
| `pair_code_invalid` | 401 | `Pairing code invalid or expired: run agent-inbox pair again.` |
| `ha_secret` | 401 | `Notification answer refused: wrong secret.` |
| `device_pending` | 403 | `Confirm the code on hera.`; while a device must approve: `Approve this device from an enrolled one.` |
| `device_revoked` | 403 | `This device was revoked.` |
| `roster_required` | 403 | `This needs the roster key (Face ID, Touch ID, Apple Watch or the login password).` |
| `sig_required` | 403 | `The roster key is only for approvals.` |
| `software_key_refused` | 403 | `This gateway takes Secure Enclave keys only.` |
| `simulator_refused` | 403 | `Pair the Simulator with the development gateway.` |
| `self_revoke` | 403 | `Revoke this device from another one, or at hera.` |
| `ha_source` | 403 | `Notification answer refused: not from Home Assistant's host.` |
| `ha_user` | 403 | `Notification answer refused: not your Home Assistant user.` |
| `ha_device` | 403 | `Notification answers are off: the iPhone is not an active device.` |
| `not_found` | 404 | `Item not found.` |
| `hold_not_found` | 404 | `Nothing to undo.` |
| `not_a_steward` | 404 | `No such steward.` |
| `session_not_listed` | 404 | `Session not listed.` |
| `unknown_decision` | 404 | `No such decision.` |
| `unknown_tag` | 404 | `No item for that notification.` |
| `already_answered` | 409 | `Already answered in the pane ({key}).`; `Already answered on Discord: {key}.`; `Already answered on {device name}: {key}.`; `Already answered from a notification: {key}.`; `Approved by your standing policy.`; `Default applied {HH:MM}Z: {default}.` |
| `item_changed` | 409 | `Item changed: look again.` |
| `labels_differ` | 409 | `Labels differ: answer in the pane.` |
| `hold_applied` | 409 | `Too late to undo: already sent.` |
| `resend_unavailable` | 409 | `Nothing to send again.` |
| `key_reused` | 409 | `This key is already enrolled: reset the app's keys and pair again.` |
| `not_pending` | 409 | `That device is not waiting for approval.` |
| `breaker_not_tripped` | 409 | `The breaker is not tripped.` |
| `already_approved` | 409 | `Already approved.` |
| `review_stale` | 409 | `The review changed: look again.` |
| `not_home` | 409 | `Refresh needs the home Wi-Fi.` |
| `refresh_running` | 409 | `A refresh is already running.` |
| `nonce_invalid` | 409 | `That button no longer works.` |
| `nonce_used` | 409 | `That button was already used.` |
| `nonce_expired` | 409 | `That button has expired.` |
| `push_off` | 409 | `Web push is not set up on hera.` |
| `resync` | 410 | `Too far behind: reloading.` |
| `too_large` | 413 | `Request too large.` |
| `idempotency_mismatch` | 422 | `That answer was already sent with different content.` |
| `not_answerable` | 422 | `Needs the pane for now.` |
| `needs_pane` | 422 | `Answer in the pane.` |
| `steward_not_ready` | 422 | `Answer in the pane or on Discord: the steward has not read the app's label yet.` |
| `invalid_choice` | 422 | `Not one of its options.` |
| `choice_needs_pane` | 422 | `This option needs the pane.` |
| `condition_not_allowed` | 422 | `A condition goes only with a steward's letter.` |
| `use_answer_bar` | 422 | `Use the answer bar.` |
| `confirm_control` | 422 | `Confirm: {effect}.` (C11.6) |
| `confirm_command` | 422 | `Send as a command?` |
| `needs_confirmation` | 422 | `Confirm first.` |
| `text_too_long` | 422 | `Too long: at most {n} characters.` |
| `empty_text` | 422 | `Nothing to send.` |
| `one_line` | 422 | `One line only: no line break or tab.` |
| `placeholder_text` | 422 | `That is the field's own placeholder: word it differently.` |
| `use_done` | 422 | `A chat leaves with Done for now.` |
| `notices_only` | 422 | `Only notices can be marked read together.` |
| `chat_unavailable` | 422 | `Chat with this session in the pane for now.` |
| `resend_needs_pane` | 422 | `Not sent: the session is no longer listed.` (Send again to a session that the catalog no longer lists, C3.4) |
| `risky_path` | 422 | `Risky: answer it on the item screen.` |
| `risky_outbox` | 422 | `Offline: answer it when hera is reachable.` |
| `risky_needs_unlock` | 422 | `Not sent: unlock to answer this one.` |
| `malformed_key` | 422 | `Not a P-256 public key.` |
| `unknown_commit` | 422 | `Unknown commit.` |
| `review_altered` | 422 | `Masked or invisible content in the diff: approve it at hera's terminal.` |
| `invalid_hold` | 422 | `The hold must be 0 to 10 seconds.` |
| `push_host_refused` | 422 | `This browser's push service is not one hera sends to.` |
| `no_subscription` | 422 | `Web push is not on for this browser.` |
| `rate_limited` | 429 | `Too many requests: wait {n} s.` |
| `device_rate` | 429 | `Too many answers in a minute: wait a moment.` |
| `refresh_too_soon` | 429 | `A refresh was asked for in the last 6 hours.` |
| `internal` | 500 | `Gateway error: nothing sent.` |
| `writes_disabled` | 503 | `Answers paused on hera.` |
| `breaker_tripped` | 503 | `Answers paused: too many in a short time. Clear it from a paired device's roster.`; from a gateway in the web mode (C0.7), where no device has a roster key: `Answers paused: too many in a short time. Reset it at hera's terminal: agent-inbox breaker reset.` |
| `router_drift` | 503 | `Answers paused on {path} until you approve the refresh.` |
| `target_paused` | 503 | `Answers to {title} paused after a refusal: check the pane.` |
| `host_unreachable` | 503 | `{host} unreachable: answer when it is back.` |

### 11.2 Receipts and the strip (§6.5, §6.8)

| `receipt.state` | `code` | Strip and `receipt.text` |
|---|---|---|
| `held` | | `Answered {key} · {title} · Undo` |
| `held` | `reply` (a Reply's hold) | `Replied · {title} · Undo` |
| `held` | `chat` (a held Chat's hold, via `router-chat`) | `Chat · {title} · Undo` |
| `held` | `no_then_chat` (a held Chat's hold, via `no-then-chat`) | `No, then chat · {title} · Undo` |
| `sending` | | `Sending {key}`; from the outbox: `Sending {key}, given {time} offline` |
| `recorded` | | `✓ Recorded` |
| `sent` | | `Sent · the steward applies it at its next turn` |
| `applied` | | `✓ Applied` |
| `awaiting_confirmation` | | `Sent; the display has not caught up` |
| `unconfirmed` | | `⚠ Unconfirmed: check the pane` |
| `uncertain` | | `Uncertain: check the session` |
| `refused` | `changed` | `That question changed or was answered locally. No input sent.` |
| `refused` | `claimed`, `not_pending` | C11.1's line for the winner, with the option it keyed, as the router's row names them, or as R1 named the winner when the row cannot be read; `Already answered in the pane` when neither names one |
| `refused` | `label_mismatch` | `Labels differ: answer in the pane` |
| `refused` | `session_changed` | `Changed in the pane: re-reading` |
| `refused` | `draft_mismatch` (R6 and R8's draft that did not verify, cleared, C8.8) | `Not sent: the typed text did not match; nothing entered` |
| `refused` | `box_open` (AR1's guard: pi-ask-user's box or Pi's input form is open in the session, over the question, C8.2; and R1's `box_card`, the question being a box's own card whose box is not drawn in the pane, C8.2) | `Not sent: a box is open in the session; answer it there first` |
| `refused` | `closed` (S2's line) | `Already decided: {decision}` |
| `refused` | `item_changed` | `Not sent: item changed` |
| `refused` | `not_sent` (C8.2: the spent `publishing` wait; an `error` or a timeout settled to `pending`; `invalid_choice`, `custom_choice`, `bad_request` and `not_found`, whose reason goes only to the gateway's `router.bug` log; an `expired` answer, whose dialog's own timer left no time for a key; C8.8's `always_allow`; and R1's `pane_in_mode`, the pane in a tmux mode at the answer's read, after which the item is `open` again and can be answered once the pane is out of the mode) | `Not sent` |
| `refused` | `router_drift` (C11.1's line) | `Answers paused on router until you approve the refresh` |
| `not_applied` | | `Default applied {HH:MM}Z: {default}; your {key} was not applied` |
| `dropped` | `resolved` (the hold of an item that resolved on outside evidence while it waited: `Not sent: ` and C11.1's line for the winner, its first letter lowered and its closing period dropped, as `Not sent: already answered on Discord: {key}`; `Not sent` alone when no winner is known) | `Not sent: already answered in the pane ({key})` |
| `dropped` | `restart` (a hold that a start drops; a chat message whose hold a start drops shows the line as its delivery's, C11.4) | `Not sent: gateway restarted` |
| `dropped` | `revoked` (the hold of a device that the roster no longer holds active when the hold falls due: a revocation voids the device's writes, C3.6) | `Not sent` |
| `dropped` | `not_sent` (a hold that falls due while the kill switch or the breaker stands, or whose op has no applier; and one whose applier sent nothing, as for an answer its item no longer holds, which leaves `applied` for `dropped`, C2.3; an answer to a session whose answers were paused while its hold waited takes C11.1's `target_paused` line without its period) | `Not sent` |
| `cancelled` | | (the strip closes) |

While the strip offers Undo for a held write, the app may draw the line's trailing ` · Undo` segment as the Undo button: it drops exactly that segment, from `receipt.text` as from its own templates, and trims nothing else of any line the gateway composes.

### 11.3 History reasons

C1.5.

### 11.4 Chat delivery lines (§7.5, §7.6)

| `delivery.state` | `line` |
|---|---|
| `saved` | `Saved` |
| `waiting`, `queue-prior` | `Waiting for your previous message` |
| `waiting`, `queue-source` | `Saved; the session is working · {age}` |
| `waiting`, `queue-editor` | `Saved; a menu or a draft is open` |
| `not_picked_up` | `Not yet picked up: check the bridge` |
| `sending` | `Sending` |
| `sent`, discussion | `Sent {time_s}`; on a remote host before its supervised test: `Sent {time_s} · outcome may be unconfirmed` |
| `sent`, conductor route | `Sent; no reply matched yet`; on a remote host before its supervised test: `Sent; no reply matched yet · outcome may be unconfirmed` |
| `sent`, conductor route, `queued` (a working Claude session took it into its composer's queue, C8.6) | `Queued; the session is working`; on a remote host before its supervised test: `Queued; the session is working · outcome may be unconfirmed` |
| `replied` | (no line) |
| `held_unsent` | `Held: nothing sent`, for every turn or send held before anything was typed, whatever held it: a session that restarted, changed conversation or is no longer the chat's own, a send of the direct route's into a session that a discussion binds while a turn of its discussions is unsettled (C8.6), and, on the recomposed director's line, a reply from the inbox that its binding refuses: one handed over with what the chat showed, as written under a message that the session has since moved past or that is no question of its discussion's, and one handed over with nothing, as too early or as put to a message the inbox does not show (C8.4). The line names no cause, since the gateway reads none of the hold's reason; on the direct route, for a send that agent-deck refused before typing (C8.6): `Not sent: the session is working`, or `Not sent: a menu or a draft is open in the session` |
| `held_uncertain` | `Held: input may have landed; check the session` |
| `held_no_reply` | `Held: no reply yet; check the session` |
| `session_stopped` | `Session stopped {time}; your message was not sent`, or `Session stopped {time}; sent; no reply` |
| `refused` | the refusal's line; for a message whose hold was dropped, the drop's line of C11.2, as `Not sent: gateway restarted` after a restart |

A reply that follows other input is marked `after other input`.

### 11.5 Notification replacements (§9.3, §9.5, §9.7)

These are passive, have no buttons, and go under the item's tag:
- `Answered in the pane · {time}`;
- `Unconfirmed: check the pane`;
- `Not sent: the question changed`;
- `Not sent`;
- `Not sent: already answered in the pane ({key})`;
- `Not sent: answers paused on hera`;
- the automation's own `Not sent: hera did not answer` and `Not sent: hera refused the answer`.

The gateway composes all but the automation's two, as the body of C7.2's replacement. Which line goes when (C7.3, C7.9):

| When | Line |
|---|---|
| an item closed after its notification (C7.9's withdrawal) | `{reason} · {time}`, as `Answered in the pane · {time}`: `{reason}` is the item's `reason.text` as it stands (C1.5) and `{time}` its reason's `at`. A text that carries a time of its own, `default_applied`'s, `done_for_now`'s, `cleared`'s and `not_applied`'s, and the Positron form of `dropped`, stands alone, without the ` · {time}`. C7.2 says when a line takes its Positron form |
| an answer from a notification ended `unconfirmed` | `Unconfirmed: check the pane` |
| one ended `uncertain`, `refused`, `not_applied` or `dropped` | its `receipt.text` as it stands (C11.2) |
| one ended `recorded` or `applied`, and one still `accepted`, `sending`, `sent` or `awaiting_confirmation` | no line |
| a reply from a notification, whose outcome is its message's delivery (C2.2), ended `held_unsent`, `held_uncertain`, `held_no_reply`, `session_stopped` or `refused` | its `delivery.line` as it stands (C11.4); none for `sent`, `replied` and a delivery still under way |
| H5, a nonce already used (C7.3) | no line |
| H6 (C7.3) | `Not sent: the question changed` |
| the item already answered in the pane | `Not sent: already answered in the pane ({key})` |
| the item already answered, held or claimed any other way | `Not sent: ` and C11.1's line for the winner, its first letter lowered and its closing period dropped, as C11.2's `resolved` drop has it: `Not sent: already answered on Discord: {key}`; `Not sent` alone when no winner is known |
| writes paused (C7.3) | `Not sent: answers paused on hera` |
| any other refusal from H5 on, `nonce_used` apart | `Not sent` |
| the automation's own, when hera gave no answer or refused without a line of its own (C7.3) | `Not sent: hera did not answer`; `Not sent: hera refused the answer` |

### 11.6 Steward controls: the confirmation's effect (§6.4)

| Control | `{effect}` |
|---|---|
| `pause` | `pause {steward}: it stops nudging and offering` |
| `resume` | `resume {steward}` |
| `close` | `close the topic +{topic}`; `close the topic` when the topic is not known, as while it is closed |
| `drop <name>` | `drop {name} from the topic and orphan its items` |
| `D-<n> undo` | `undo decision D-{n}` |
| `purpose` | `change the topic's purpose` |
| `members`, `add` | `add members to the topic` |
| `channel` | `change the steward's channel` |

### 11.7 Device-local lines

These are the app's own (§5.3, §5.7, §9.5, §13.3, §14.3):
- `Offline: sends within 10 min of reconnecting`;
- `Queued: sends when hera answers`;
- `Not sent ({n}) · Review`;
- `Not sent · Send`;
- `Offline · last synced {time}`;
- `Live · synced {n} s ago`;
- `Notifications down since {time}`, `Notifications limited to summaries: {n} of {limit} today` and `Notifications limited to health notices: {n} of {limit} today`, the freshness line's segments for the notifier (C10.2);
- `Stream clear · synced {time_s}`;
- `End of stream · …`;
- `Face ID changed: re-pair to approve or revoke devices`; on a Mac whose roster key Touch ID guards, `Touch ID changed: re-pair to approve or revoke devices`, and on one whose roster key Apple Watch approval guards, `Apple Watch changed: re-pair to approve or revoke devices` (C4.4);
- `Paste the pairing link from agent-inbox pair on hera.` (a Mac's pairing screen, which has no scanner, C6.1), its control `Paste`, which reads the pasteboard, and `Not a pairing link.` for pasted text that is none;
- `Touch ID is unavailable: open the lid or wake the keyboard, then pair again.` (a Mac with Touch ID enrolled whose `roster` key cannot be made under it now, C4.4), and beside a rekey's code, when its new key's guard is weaker than the one it replaces, `The new roster key is guarded by {new guard}, no longer by {old guard}.`, the guards named `Touch ID`, `Apple Watch approval` and `the login password` (C4.4);
- `This code is for production: pair the Mac's Release build.` (a Mac's Debug build given a link with `env=prod`, C4.6); a Mac's Release build given `env=dev` reads the device build's `This code is for the development gateway.`;
- the roster row's guard, after the key storage when it is not `biometry` (C6.5's `roster_guard`): `{platform} · {state} · {key storage} · Apple Watch` for `companion`, and `{platform} · {state} · {key storage} · login password` for `user-presence`; and the Approve confirmation for a device whose `roster_guard` is `user-presence` adds `Its roster key is guarded by the login password only.`;
- `What should the agent do instead?`, the No, then chat sheet's prompt;
- `One line, at most 2,000 characters`, the Reply sheet's and the No, then chat sheet's hint;
- `Capabilities`, the health view's label for `router_copy.capabilities` (C10.1), its values shown as the names of those that are true, `R1 R2 R6 R8`, where R8 reads `R8 (answers only)` while `r8` is true and `no_then_chat` false, and `Handover` follows them while `handover` is true, as `R1 R2 R6 R8 Handover`;
- `The audit was pruned past this device's checkpoint at record {seq}.` (the alarm `chain:<seq>` of C2.4's base rule, added 2026-11-08);
- `The audit ends before this device's checkpoint at record {seq}.` (the alarm `chain:<seq>` of C2.4, for a page whose `audit.head` is below the checkpoint; acknowledging it resets the checkpoint in the native app, and a web device, whose alarm of it takes no acknowledgement, offers `Pair this browser` in its place: C2.4, J51); a web device ends the alarm's line with its instruction, ` Pair this browser again.`, so that the line reads `The audit ends before this device's checkpoint at record {seq}. Pair this browser again.` (John's decision J51 of 2026-11-23, in the words he accepted on 2026-11-24, J58);
- `This build expires in {n} days` (`This build expires in 1 day` when one);
- `Pairing failed: codes differ`;
- `Confirm on hera: {code}`, with the code shown as `239 620`;
- `{n} new blocking ↑`;
- `This browser is not paired.`, the unpaired screen (web design 5.3; here and below `web design` is the design of 2026-11-16);
- `Pair this browser`, the pairing screen's one button (web design 5.2); a page that already keeps a key asks `Replace this browser's pairing?`, its controls `Replace` and `Cancel`;
- `Pairing lapsed: run agent-inbox pair again.`, a pairing not confirmed within 600 s (web design 5.2);
- `This device's clock differs from hera's by more than a minute.`, in the freshness line's place after 401 `signature_stale` (web design 7.4);
- `Storage: persistent` and `Storage: the browser may clear it, and this browser would then be paired again`, in Settings, by `navigator.storage.persisted()` (web design 5.4);
- `Inbox` and `Inbox ({n})`, the page's title, `{n}` C2.6's `badge` when it is above 0 (the open blocking and time-sensitive items of the unread stream on reachable hosts), not the unread count; `Positron item` on a Positron item's screen (web design, section 8, E16);
- `No item for that link.` and `Offline: that item opens when hera answers.`, at `/item/<tag>` for a tag hera does not hold, and for one the page cannot ask about (web design, section 8, D14);
- `Offline: opens when hera answers`, the composer of a chat whose messages the page has not listed (web design 7.3, E15);
- `New device paired: {name} ({platform}), {time}`, the web device's alarm `device:<id>`, for a device that reads active and that this browser has not acknowledged, cleared by Acknowledge (web design 5.5); `{time}` is the device's pairing time, with its date when that is not today;
- `The audit chain broke at record {seq}.`, the alarm `chain:<seq>` of a link that does not verify (C4.5); the native app's line, entered here for the first time;
- `An action was recorded in your {name}'s name that it did not take.`, the device's own alarm `stranger:<id>`, `{name}` this device's roster name: an answer, a message or any other signed write recorded in the device's name that its journal lacks (C2.4). The words are John's (his decision J67 of 2026-11-25), given once the alarm was raised for a write that is no answer (J54); before it the line read `An answer was recorded in your {name}'s name that it did not send`, which the native app as built still draws. C11.8's `answer-unsigned` is hera's own notice and keeps its own words;
- `Update ready`, a segment of the freshness line, after the notifier's and before `{n} to check`, while `health.web.bundle` is not the page's own (web design 9.3); its control, in Settings and Health, `Reload`;
- `Double the hold`, in Settings; the web's form of the doubled hold (web design, section 8, E17);
- `Web push on this device`, `Install the app to the Home Screen to turn web push on` and `Send a test`, in Settings, per browser (web design 10.2);
- `Reload and lose the Positron draft?`, the question `Reload` asks before it drops a Positron draft (web design 9.3);
- `Reload and lose the reply you began?`, the question `Reload` asks before it drops a letter chosen on a personal item's reply, the letter sheet of a steward's question: the letter is in memory alone, where the condition typed beside it is stored on the device and outlives a reload, so that a condition alone asks nothing, and whatever a Positron item's sheet holds asks the Positron draft's question (the words as the web client wrote them, accepted by John as written on 2026-11-23, J52; web design 9.3);
- `Web push is blocked for this site in the browser's settings`, in Settings, under the web push setting, where the browser refuses the permission;
- `Reset it at hera's terminal: agent-inbox breaker reset`, in the health view under a tripped breaker, which no browser clears (web design 5.6 row 15, E10);
- `Install: Add to Home Screen, Add to Dock, or the browser's Install`, in Settings while the page is not installed (web design 9.1);
- `Proxy`, `Web push` and `Home Assistant`, the health view's labels for `proxy`, for `notifier.push` and for the notifier's own state (C10.1; web design 5.6 row 11 and 10.2), `Home Assistant` also the heading of its path in Settings; and `{state} · {n} browsers`, web push's value there, `{state} · 1 browser` for one, `{state}` as hera served it;
- `Pairing is under way in another window of this browser.`, the line of a pairing that is not begun because another window of the browser has one under way: one pairing at a time for the browser (web design 7.8);
- `hera's answer could not be read.`, in the freshness line's place under the page's `decode` fault, an answer of hera's that it could not read (web design 7.4);
- `This page stopped on an error. Reload it.`, in the freshness line's place under the page's `internal` fault, an error of its own (web design 7.4);
- `then`, between the two keys of a sequence in the key help, as `G then I` (web design, section 8);
- `{host} · {state}`, this browser's push subscription in Settings, under the web push setting, both as hera served them (C7.10);
- `Copied` and `Could not copy.`, in the place of a pane's `Copy` for about 2 seconds after a copy the browser took, and after one it refused or could not make (J46, 2026-11-22), and on the page's notice line for about 2 seconds after `Copy id` on a row, an item or a chat, by the same two outcomes (J62, 2026-11-24);
- `menu`, `review`, `goal draft`, `prompt` and `permission dialog`, the `{place}` of an item's status segment `Waiting at a {place} for {age}` (§6.2), by the item's `source`: `menu`, `review`, `goal-draft`, `prose-yesno` or `declared` (C8.12), and `permission`; an item of another source reads no such segment (the native app's words, entered here at the web client's parity pass, 2026-11-27);
- `Acknowledged in the last 30 days`, in the health view of a web device, the heading of the alarms acknowledged within the 30 days for which their records are kept, listed under those that stand, each with its line and the time of its acknowledgement and with no control (C2.4; John's decision J50 of 2026-11-23, in the words he accepted on 2026-11-24, J58);
- `this browser`, the `{name}` of the stranger's line above before any roster names this device.

### 11.8 The gateway's notices (§8.1)

The item's `ask`, by check:

| Check | `ask` |
|---|---|
| `scanner-silent` | `Scanner has not completed a pass for 5 min` |
| `host-<host>` | `{host} unreachable 15 min with {n} open items` |
| `router-drift` | `Router store changed: answers paused on {path} until you approve the refresh` |
| `router-changed` | `Router changed: {n} files, {m} commits · Review` (not time-sensitive) |
| `refresh-failed` | `Refresh failed on hera: {cause} · the {name}'s build expires {date}` |
| `build-unapproved` | `Installed build matches no approved commit` |
| `reconcile` | `Reconciliation: {n} pages reached Discord but not the app` |
| `answer-unsigned` | `An answer was recorded in your {name}'s name that it did not send` |
| `not-applied` | `Default applied after your answer: {q-id}, your {key} was not applied` |
| `breaker` | `Answers paused: the breaker tripped ({cause})` |
| `roster-unseen` | `A device you did not approve is enrolled: {name}` |
| `ha-down` | `Notifications down: Home Assistant unreachable since {time}` |
| `ha-limit` | `Home Assistant's limit: {n} of 500 today` |
| `ha-refused` | `Notification answer refused: {secret, host or user}` |
| `ha-unsent` | `Gateway restarted with {n} unsent notifications`; for one, `Gateway restarted with 1 unsent notification` |
| `push-down` | `Web push down since {time}` |

The four `ha-` notices' episodes (CC-60): `ha-down` is open while C7.9's condition holds, its `{time}` the failure that opened it; `ha-limit` is one episode a UTC day, opened by a report that names the rate limit, its `{n}` the day's count then (C7.4); `ha-refused` is one episode while refusals for the secret, the host or the user come, ended after 24 hours without one, its `{secret, host or user}` one of the words `secret`, `host` and `user` (C7.4); and `ha-unsent` is one event at a start, its `{n}` the notifications found unsent (C7.9). How each ends: `ha-down` is cleared when its condition ends, with C1.5's `Running again {time}`; `ha-limit` at midnight UTC and `ha-refused` after its 24 hours are settled, not cleared, each notice left in the stream until John reads it, as an event's is; and `ha-unsent`, an event, stays until he reads it. All four are time-sensitive; `ha-down` alone is never sent to Home Assistant (C7.8).

The `push-down` notice's episode (C7.10): it is open while every device that holds a push subscription is in its outage, and is cleared by the first push that a push service accepts, or by a start that finds web push no longer configured (C7.10, Configuration). It is time-sensitive.

### 11.9 The doing line (§10.3; CC-56)

A session's `doing` (C3.7) is the gateway's, made from its row as its host last listed it; the status words and their reasons are C3.8's. From the row's `background_work` when it carries one: its kind's line, a workflow's followed by its progress when it gives `steps` and either's followed by its elapsed time when it gives one. Else `watcher armed` for substate `watching`. Else, for substate `background-work` with a `substate_detail`, the line of the kind C3.8 reads from it when that kind is `bash`, `shell`, `monitor`, `watcher` or `watching`, else `{detail}`; for any other substate with a `substate_detail`, `{detail}`. Else `null`. `{task}` is `background_work.task` sanitized and cut at 80 characters, `{detail}` the `substate_detail` sanitized and cut at 200, each cut ending in `…`; `{step}` and `{steps}` are integers; `{elapsed}` is agent-deck's text, as `18m32s`, when it matches `[0-9]+[hms](?: ?[0-9]+[hms])*`, else the elapsed segment is left out. An `elapsed` of more than 16 characters is left out too, and a `step` or `steps` that is no integer from 0 to 999,999,999 reads as none, which leaves the progress out. No doing line passes 200 characters: a line made from a row's `background_work` is cut there as `{detail}` is, ending in `…`. Of a row's `substate_detail` the gateway keeps only its first 4,000 characters, less a word that the cut falls in, before anything else reads it: the doing line and C1.2's live line are made of what is kept. For a shell, a monitor or a watcher only its kind is shown, never its task or its command line (SEC-11).

| Case | Line |
|---|---|
| `workflow`, with a task | `workflow: {task}` |
| `workflow`, without one | `workflow` |
| `agent`, with a task | `agent: {task}` |
| `agent`, without one | `agent` |
| `bash`, `shell` | `background shell` |
| `monitor` | `monitor` |
| `watcher`, `watching` | `watcher armed` |
| any other kind | `background work` |
| a workflow's progress, appended | ` · {step}/{steps}` |
| the elapsed time, appended | ` · {elapsed}` |
| a `substate_detail` that names no shell, monitor or watcher | `{detail}` |

The on-screen read (C3.7) serves `null` in place of the three rows `background shell`, `monitor` and `watcher armed`, with or without an elapsed time, since such work is not the session's own and the row's reason says it while the session is at its prompt; the session's detail serves them as the table has them.

### 11.10 The dashboard's device lines (§10, §11)

These are the app's own, composed from the fleet's values (C3.7) and the health snapshot. The nine words are C3.8's Word column, and `reason.text` and `doing` are the gateway's (C3.8, C11.9).

| Where | Line |
|---|---|
| the Fleet's title, the sidebar's group and ⌘3's command | `Fleet` |
| the Fleet's header line (C10.2) | `{host} {n}`; `remotes {n}`; `{host} unreachable {age}`; `mail paused on {host}`; `mail paused on {host} as of {time}` |
| a fleet source that is `unreadable` (C10.2) | `Topics unreadable: agent-mail channels failed`; `Mail pause unknown: agent-mail doctor failed`; `Last responses unreadable: agent-deck session output failed` |
| the sections, in their order (§10.1) | `Needs you {n}`; `Stewards and conductors`; `Topics`; `Sessions · {host}` |
| a host's section: its archived sessions, and its reach while unreachable | `{n} archived`; `unreachable since {time}` |
| the collapsed group of stopped sessions | `Stopped {n} ›` |
| the iPad sidebar's Fleet entries (§11) | `Needs you`; `Stewards and conductors`; `Topics`; `Hosts` |
| the Fleet table's sort orders (§11) | `Status`; `Host`; `Last activity` |
| an age (§10.4): in a row's age column `now` below a minute, else `{n}m`, `{n}h`, `{n}d`; inside `… {age} ago`, `{n} s` below a minute, else `{n}m`, `{n}h`, `{n}d` | `now`; `{n} s`; `{n}m`; `{n}h`; `{n}d` |
| a grey value, and the Fleet's header while its snapshot is old (C3.7's ages and grey; `{time}` from its source's `as_of`, or the snapshot's `at`; a grey said line's from its read's own `as_of`, under the line and before the row's own, once when the two read the same, and a line greyed only by its on-screen read's age that has no `as_of`, from that read's `at`) | `as of {time}` |
| a session row's last line (§10.3; C3.7's on-screen read says which) | `doing: {doing}`; `said {time} "{said}"`; `said "{said}"` |
| a session's role mark (C3.7) | `director`; `steward`; `conductor` |
| a steward's row (§10.5); `not running` for a Conductor with `session_id` `null` | `+{topic}`; `tick {tick} · open {open} · active {active} · last post {age} ago`; `last post none`; `doorbell missing`; `no STATUS`; `not running` |
| the director's row: `running` from its Conductor's `running`, `{age}` since the health snapshot's `scanner.last_pass_at` | `running · last scan {age} ago`; `not running` |
| a topic's row (§10.5) | `+{channel}`; `{n} posts in 7 days`; `1 post in 7 days`; `last {HH:MM}Z`; `last post none`; `{n} members`; `1 member` |
| the topics, when agent-mail cut its text | `Topics cut at 8 KB` |
| a topic's screen | `Purpose`; `Subscribers listed`; `Steward {name}`; `No steward` |
| a session's detail (§10.6); `Last response` when its `at` is `null`; `No last response` for a session hera has read (`as_of` set) that has none | `Last response {time}`; `Last response`; `No last response`; `Last response cut at 64 KB`; `Doing`; `Open items`; `Pane`; `Chat` |
| the Fleet's list, under its header, while the Mac has idled in front and the fleet is dropped (§13.13); a click or a key brings the fleet back | `Hidden while this Mac is idle` |
| the Fleet's list, under its header, where the device holds no snapshot to draw and hera cannot be reached (the fleet is held in memory only, C1.6, and goes when the app leaves the front); with a snapshot the header's `Offline · last synced {time}` and the grey rows say it | `Nothing to show while hera is unreachable` |
| a second pane view, in any tab of the browser, while another view polls for the device (web design 7.8) | `The pane is open in another window.`; its control `Show it here` |
| the Fleet's list while the page has stood in front for 10 minutes with no key or pointer input, on every device (web design, section 8); and, since the web client's parity pass, a pane, a session's detail, a steward's, the inspector and the History, each of which stands empty of its text then | `Hidden while this page is idle` |
| a steward's detail (§10.5, §10.6) | `Status`; `Purpose`; `Members`; `Open questions`; `Decisions`; `Digest`; `Read DIGEST.md`; `No DIGEST.md`; `DIGEST.md cut at 32 KB` |
| a member's row | `{name} · {host} · {harness}` |
| a decision's line, by its `by` (`john`, `default`, `worker`, `other`); a decision with no q-id leaves out its ` · {q_id} {letter}` | `{decision} {HH:MM}Z · {q_id} {letter} · by John`; `{decision} {HH:MM}Z · {q_id} {letter} · by steward default`; `{decision} {HH:MM}Z · {q_id} {letter} · by a worker`; `{decision} {HH:MM}Z · {q_id} {letter} · by {who}` |
| a Positron session's detail, its title (C1.6) | `Positron item` |
| a pane's heading in the web client: `Pane`, then the session's title as its row has it, or its id where it has none; for a Positron session, and until the fleet has said that the session is none, `Positron item` in the name's place (C1.6; John's decision J63 of 2026-11-24). The name is drawn in the screen alone, and goes to no title, no address and no store | `Pane {title}`; `Pane Positron item` |

### 11.11 The notification's lines (§9.2, §9.3; CC-58)

The gateway composes every notification it posts (C7.2) from these, and the companion app shows them as they stand. `{kind}` is the title's kind label, `{title}` and `{host}` the asker's; `{key}` and `{label}` are an option's; `{by}` is the default's own deadline cell (`default.by_text`) or, for want of one, the deadline as `{time}`; `{n}` is a count of 2 or more.

| Where | Line |
|---|---|
| the title's kind label, for `poll`, `yesno`, `chat` and `notice` | `POLL`; `YES/NO`; `CHAT`; `NOTICE` |
| the title, the second and the fourth for a risky or protected item | `{kind} · {title} · {host}`; `{kind} ! · {title} · {host}`; without the asker's title, `{kind} · {host}`; `{kind} ! · {host}` |
| an option of the body's options line, the second for the recommended one; they are joined by ` · ` | `{key} {label}`; `★{key} {label}` |
| the body's default line | `Default by {by}: {default}`; `Default: {default}`; `Deadline {time}`; `No deadline. The session waits.` |
| a Positron item's body | `Positron item` |
| the body of an item that does not fit | `Open it in the app to read it whole.` |
| an answer button, the third and the fourth for the recommended option | `{key} {label}`; `{key}`; `{key} {label} ★`; `{key} ★` |
| the other buttons | `Later`; `Open`; `Reply`; `Mark read`; `Done for now` |
| the summary's title | `Agent inbox` |
| the summary's body, the first two when all its items are on one host and none of them is Positron's (C7.8) | `{n} blocking items from {host}`; `1 blocking item from {host}`; `{n} blocking items`; `1 blocking item` |
| the body of a web push test (C7.10) | `Notifications are on for this browser.` |

A web push test's title is the summary's. A replacement's lines are C11.5's.

### 11.12 The web client's own lines (the look and feel)

These are the web client's own, composed by the page; the addendum of 2026-11-17 says where each is read.
- `Theme`, the setting's name (A2.2);
- `System`, `Light` and `Dark`, its three choices;
- `Agent Inbox`, the brand, beside its mark (A3.1; the design's 9.1 `name`);
- `blocking or time-sensitive`, the hidden unit after the Inbox entry's count (A3.1; C2.6's `badge`);
- `device alarm` for 1, else `device alarms`, the hidden unit after the Health entry's count;
- `Close`, a sheet's close button, and a removable thing's button (A4.6);
- `Latest`, the pill that returns a pane to its foot (A4.14);
- `Armed: {label}. Return to confirm.`, the announcement of an armed option (A4.1);
- `Keys`, the key help's title (A7);
- `Anywhere`, `Stream`, `Item`, `Chat`, `Fleet` and `Pane`, the key help's groups;
- `Quick replies`, the strip's name and the editor's (A8);
- `Add`, `Remove`, `Move up` and `Move down`, the editor's controls;
- `{n} of 12`, the editor's status line;
- `Not added: at most 40 characters, this one has {n}.`, a reply refused for its length;
- `Not added: already in the list.` and `Not added: the list holds 12.`, a repeat and a thirteenth refused (A8).

### 11.13 The terminal's line for the notifier's phone (C3.6, C6.1; CC-95)

These are no line of the app's: `agent-inbox revoke` and `agent-inbox pair`'s offer say one of them on stderr, after `revoked <device id>`, when the device the terminal has just revoked was the one that `ha_iphone` named (C7.7). `{id}` is that device's id and `{name}` the pairing's name as the key holds it. Nothing is said of any other device, and under a name nothing where an active device of the name is left, which is then the phone.

| Where | Line |
|---|---|
| `ha_iphone` holds the device's id | `{id} was ha_iphone in gateway.toml: Home Assistant's notifications are off until that key names an active device` |
| `ha_iphone` holds a pairing's name, and no active device of that name is left | `{id} was the phone, which ha_iphone names as {name}: Home Assistant's notifications are off until a browser is paired under that name` |

## 12. Test vectors

Swift and Python must both reproduce every value here. Each was computed in Python and reproduced by an independent Swift implementation with CryptoKit on 2026-11-07. The keys are test keys, with the private scalars 1, 2 and 3, and must never be used for anything else.

### D1 to D3: the display digest (C5)

**D1, a Claude poll.** Input:

```json
{"v": 1, "id": "qna:2b3b5c56de32", "kind": "poll",
 "ask": "Write the migration for file (2) only, or both?",
 "options": [{"key": "1", "label": "File (2) only"},
             {"key": "2", "label": "Both files — one migration"},
             {"key": "3", "label": "Neither: leave café as is"}],
 "command": null,
 "asker": {"session_id": "0a1b2c3d-1794000000", "title": "ares-pipeline", "host": "hera"},
 "router": {"row_id": "2b3b5c56de32", "question_index": 0,
            "fingerprint": "99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5"},
 "binding": null}
```

Canonical bytes, 497 bytes of UTF-8 (`—` is `e2 80 94`, `é` is `c3 a9`):

```
{"ask":"Write the migration for file (2) only, or both?","asker":{"host":"hera","session_id":"0a1b2c3d-1794000000","title":"ares-pipeline"},"binding":null,"command":null,"id":"qna:2b3b5c56de32","kind":"poll","options":[{"key":"1","label":"File (2) only"},{"key":"2","label":"Both files — one migration"},{"key":"3","label":"Neither: leave café as is"}],"router":{"fingerprint":"99d8d7b10cd725c95e3cd3f80421c948bb29418ccb9204daae140c10f1fc04c5","question_index":0,"row_id":"2b3b5c56de32"},"v":1}
```

SHA-256: `3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a`

**D2, a steward question.** Input:

```json
{"v": 1, "id": "stq:nix-steward:nix-4", "kind": "poll",
 "ask": "pin nixpkgs to 24.11",
 "options": [{"key": "A", "label": "pin"}, {"key": "B", "label": "follow unstable"}],
 "command": null,
 "asker": {"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "host": "hera"},
 "router": null, "binding": null}
```

Canonical bytes, 280 bytes:

```
{"ask":"pin nixpkgs to 24.11","asker":{"host":"hera","session_id":"5e6f7a8b-1794003600","title":"nix-steward"},"binding":null,"command":null,"id":"stq:nix-steward:nix-4","kind":"poll","options":[{"key":"A","label":"pin"},{"key":"B","label":"follow unstable"}],"router":null,"v":1}
```

SHA-256: `988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53`

**D3, a risky yes/no with a command**: quotes, a backslash, LF, TAB, two- to four-byte UTF-8 and U+2028. Input, written in ASCII with JSON escapes:

```json
{"v": 1, "id": "qna:9f3c0d1e2a4b", "kind": "yesno",
 "ask": "Do you want to proceed?",
 "options": [{"key": "1", "label": "Yes"}, {"key": "2", "label": "No"}],
 "command": {"text": "sudo systemctl restart ingest-worker && echo \"done\" > /tmp/\u00e9tat\n\tgrep -c '\\d' log \u2014 \ud835\udd38\u2028end",
             "warning": "Runs as root on andoria-08"},
 "asker": {"session_id": "c3d4e5f6-1794010000", "title": "ingest-worker-2", "host": "andoria-08"},
 "router": {"row_id": "9f3c0d1e2a4b", "question_index": 0,
            "fingerprint": "f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8"},
 "binding": null}
```

Canonical bytes, 545 bytes. U+2028 is written literally, and is shown here as `⟨U+2028⟩`. The non-ASCII bytes, in order, are `c3 a9` (é), `e2 80 94` (—), `f0 9d 94 b8` (𝔸) and `e2 80 a8` (U+2028).

```
{"ask":"Do you want to proceed?","asker":{"host":"andoria-08","session_id":"c3d4e5f6-1794010000","title":"ingest-worker-2"},"binding":null,"command":{"text":"sudo systemctl restart ingest-worker && echo \"done\" > /tmp/état\n\tgrep -c '\\d' log — 𝔸⟨U+2028⟩end","warning":"Runs as root on andoria-08"},"id":"qna:9f3c0d1e2a4b","kind":"yesno","options":[{"key":"1","label":"Yes"},{"key":"2","label":"No"}],"router":{"fingerprint":"f6fb826c934fd41a8584fd5af3cf4bfa7b8f0e50eef71814cf15390175ae0bd8","question_index":0,"row_id":"9f3c0d1e2a4b"},"v":1}
```

SHA-256: `c11494b3caf94189c5151f428d5d2b1efada0600d2cc48706d205b07e44bee53`

### S1: a signed request (C4)

| | Value |
|---|---|
| Key | private scalar 1. Public key, the generator: `046b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2964fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5`; as base64url, `BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU` |
| Request | `POST /v1/items/qna:2b3b5c56de32/answer`, no query |
| Body | C3.3's example, compact, 250 bytes: `{"answer_id":"0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10","choice":"1","condition":null,"display_digest":"3ad37678769afcbfcadee15e655fda601eff0440fd0d4bfea59e8d90bcc1156a","given_at":"2026-11-07T22:20:05.123Z","hold_ms":3000,"outbox":false,"path":"screen"}` |
| `created`, `nonce` | `1794090005` (2026-11-07T22:20:05Z); `NmkxjQ3gLBio8-S9irAVuQ` |
| Content-Digest | `sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:` |
| Signature-Input | `inbox=("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"` |
| Signature base | the five lines below, 285 bytes, SHA-256 `4ccabcd09319bf1d7c909b039e424635a5f34fdc0186944d0e2ce8543d30bbfa` |
| Signature | `inbox=:3EpWDarkw3uWk4rHluHZqR5CD/s49oF+em/UBgQDQew40tiAne2zwdooZkazK16UX8bqL1v3GxzdLiKnHznAAw==:` |

```
"@method": POST
"@path": /v1/items/qna:2b3b5c56de32/answer
"@query": ?
"content-digest": sha-256=:8SIc4BlJkgfErkN6UTkgVJMsYI0u2+41hA6+W+A/1zY=:
"@signature-params": ("@method" "@path" "@query" "content-digest");created=1794090005;keyid="7c1e2b9a40d3.sig";nonce="NmkxjQ3gLBio8-S9irAVuQ"
```

The signature is RFC 6979's deterministic ECDSA, normalized to low S, as raw `r ‖ s`. Its implementation was checked first against RFC 6979's own P-256 and SHA-256 vector. Both sides must *verify* it; signers produce randomized signatures, which is correct.

The empty body's digest, for every GET and DELETE: `sha-256=:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=:`.

### P1: the pin and the comparison code (C0.1, C6.3)

| | Value |
|---|---|
| Leaf key | private scalar 3. Point: `045ecbe4d1a6330a44c8f7ef951d4bf165e6c6b721efada985fb41661bc6e7fd6c8734640c4998ff7e374b06ce1a64a2ecd82ab036384fb83d9a79b127a27d5032` |
| SPKI | the 26-byte prefix plus the point, 91 bytes |
| `pin` | `2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6` |
| `code` | `day6-mTEWr8OgGabwfPAjg` |
| `sig_key` (scalar 1) | `BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU` |
| `roster_key` (scalar 2) | `BHzyexiNA09-ilI4AwS1GsPAiWnid_IbNaYLSPxHZpl4B3dVENuO0EApPZrGn3Qw27p9reY86YIpngS3nSJ4c9E` |
| SHA-256 of the input | `1218fb75617f5844c143d2f8a9862ca56ea13a433931ca3d9a71c3aaa1e3a93b` |
| First 8 bytes | `0x1218fb75617f5844` |
| Comparison code | `239620`, shown `239 620` |

### P2: the comparison code of a web pairing (C6.3)

The gateway and the web client must both reproduce it. It was computed in Python on 2026-11-16, and again on 2026-11-18 for the origin that production has by John's decision of that day; the app, which pairs no `web` device, has no part in it.

| | Value |
|---|---|
| `code` | `day6-mTEWr8OgGabwfPAjg` |
| `sig_key` (scalar 1) | `BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU` |
| `origin` | `https://inbox.hera.lan` |
| The input's length | 153 bytes |
| SHA-256 of the input | `d3c0152d27db812f9af38b6a4a565ee01e6f4333970f21d0f0b954d6ea3ddd2a` |
| First 8 bytes | `0xd3c0152d27db812f` |
| Comparison code | `648943`, shown `648 943` |

The same code and key under `https://inbox-dev.hera.lan` give `996768`, and under `http://127.0.0.1:7444`, `734394`. Under `https://inbox.vulcan.lan`, the origin of this vector until 2026-11-18, they give `170315`, from an input of 155 bytes: an implementation that still holds that vector reproduces the same arithmetic.

### A1: the audit chain (C4.5)

| | Value |
|---|---|
| `hash_0` | 64 zeros |
| `body_sha256_1` | `2c8a995c328928f6b690413cb5e4c8070f65f275a7cc2aa573b9fd4fad0dae13`, the SHA-256 of `{"op":"pair","seq":1}` |
| `hash_1` | `a082696710ffad16784689a16a63a57d0b5fd400908122bb52781d1861b8c862` |
| `body_sha256_2` | `b73f69eaf157bc399acb4b111cae77140471b00d64c716e47fc3cac75e4caff6`, the SHA-256 of `{"op":"answer","seq":2}` |
| `hash_2` | `23e197243b359ee3b640f5427dd928177819ec4f6b49b0953c7f2d2f66b7008b` |

### H1: Home Assistant patterns

C7.5's table.

The derivations of C7.1, C7.3 and C7.5, for a test tag key of the 32 bytes `00` to `1f` in order:

| | Value |
|---|---|
| Tag key | `000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f` |
| `tag` of `qna:2b3b5c56de32` | `4eb450bb3e22b520` |
| `group` of the session `0a1b2c3d-1794000000` | `f10774211135067e` |
| The summary's `tag` | `52594a91128aeb51` |
| The summary's `group` | `8db04248183744a8` |
| The nonce `IQ1fYFGJ1gIYLRsnaQhxhg`, as stored | `c7cd2db9b8d48ea609efbe3f971103d8e7ff8f18287bf2731d341e85045c3245` |
| The test secret `dGVzdC1zZWNyZXQtbm90LWZvci1hbnktcmVhbC11c2U`, as `ha_secret_sha256` | `fc696bf8d3c0708a7d7081b21abb54f93a37bf798e3d67c4e83ac2936653e7f5` |

C7.2's notify example is the composition's vector: the gateway composes it from D1's item as C1.7 serves it, a routine poll with option 1 recommended, with the three nonces given. Its `tag` is the one that C1.7's item carries and its `group` is given with it; neither comes from the test key above. Its body has 157 characters, and the whole webhook body, as compact JSON, 1,023 bytes.

### W1: web push encryption (C7.10)

The gateway's encryption gives the message of RFC 8291's Appendix A for that appendix's plaintext, keys, salt and authentication secret. The values are the RFC's and are not repeated here, but for the message's length, 144 bytes, and its first 22 characters in base64url, `DGv6ra1nlYgDCS1FRnbzlw`, the salt. The gateway alone must reproduce it: a browser decrypts a push by itself, and neither the web client nor the app encrypts one.

## 13. Contract calls

Each of these settles a shape the design left to the builder (§18). Each section above says why.

- **CC-1.** Ports 7443 (production) and 7444 (development); in `addresses` mode, TLS 1.3 only, and `/v1/ha/*` on the LAN listener only, and on neither while the notifier has no configuration; in `loopback` mode, one plain HTTP listener on 127.0.0.1, with `/v1/ha/*` on it (CC-76, CC-82).
- **CC-2.** A gateway-local P-256 CA and leaf. The app pins the SHA-256 of the leaf's SPKI, in hex, built from the fixed P-256 prefix; Home Assistant trusts `ca.pem`.
- **CC-3.** Every schema key is emitted, with `null` for no value; unknown keys are ignored; a breaking change moves the API to `/v2`.
- **CC-4.** Timestamps are UTC strings with milliseconds and `Z`; no floating-point numbers anywhere on the wire; durations are integers named `_ms` or `_s`.
- **CC-5.** The sanitizer's output alphabet, which the app neither normalizes nor alters.
- **CC-6.** Identifier formats: device ids are 12 hex characters assigned at pairing; key ids; lowercase UUID v4 for every id the device or the gateway makes; the `pipe:` check names and their episodes; the pseudo device `ha`, outside the device id's alphabet.
- **CC-7.** The error body (`code`, `reason`, `args`, `retry_after_s`) and the meaning of each status code.
- **CC-8.** The item's JSON names and sub-objects, with `stream` as the authoritative run membership, `positron` and `withheld`, `notice_action`, `option.enabled` and `escapes.via`; the nonces' hashes stay on hera.
- **CC-9.** The source `conductor`, for the chats of the direct route: with stewards, conductors and any other session, and a prose question's, which joins its session's `chat:` item; a `page:` item is a notice.
- **CC-10.** The states, receipt states and reason codes on the wire, with their texts, `cleared`'s four among them.
- **CC-11.** The withheld text set for Positron items, and the four calls that alone return it; the fleet's two session reads, which alone return a session's said line, doing text and last response; the fleet, its frames and the details kept in memory only and dropped with every Positron text.
- **CC-12.** "Changed · Show new version" fires on a change of `display_digest`, not of `rev`.
- **CC-13.** The event envelope `{seq, at, type, data}` with the types `item`, `message`, `hold` and `roster`; health, counts and fleet travel only as stream frames.
- **CC-14.** Sync's query parameters (`audit_after`, `build`, `profile_expires`); its response; audit summaries carrying answer ids; resuming from the open-items `head` after a 410.
- **CC-15.** The SSE framing, with ids for log events only, the cursor in the signed query, the reconnection backoff, and 410 before the stream opens.
- **CC-16.** `POST /v1/presence`, since SSE carries nothing upstream; a key press in the app is a touch on any device with a hardware keyboard, text typed into the app's fields is one on any device, and on a Mac a click is too.
- **CC-17.** Holds: `hold_ms` from 0 to 10,000; a uniform 202 body; only the originating device may cancel; a restart drops pending holds.
- **CC-18.** Idempotency: only an accepted request binds an id; a binding tuple for each call; a replay answers 202 with `replayed`; every transmission is signed afresh.
- **CC-19.** A steward's condition travels on the answer call; reply and drop carry `display_digest`; drop, undo and revoke need `confirmed: true`.
- **CC-20.** Send again carries a new `resend_id`, which becomes the new message's id, and goes by the route that held the original: a discussion's turn held before its send as a new turn of that discussion, by R2 under the event `app:<device>:<resend_id>`, and a message of the direct route's by the direct route to the session's current conversation (amended by John's decision of 2026-11-14: a discussion's turn no longer goes by the direct route; and by his decision of 2026-11-15, CC-75: save where the chat ends, at that tap, with a message that the director does not hold); it carries `shown_message_id`, what the chat shows at its tap (CC-74).
- **CC-21.** `GET /v1/chats/{chat_id}/messages`, for Positron chats and refilling after a resync.
- **CC-22.** `GET /v1/fleet` returns the director and the stewards as `conductors`, under a `fleet_rev` kept in memory, with each steward's `text_version` and `text_ok`, beside the hosts, the sessions and the topics of C3.7; any other conductor is a session with its role marked.
- **CC-23.** A refresh is refused when it arrives through the WireGuard listener, more than once in 6 hours per device, or while one runs.
- **CC-24.** Limits: 4,000 characters of text; 2,000 on one line, with no line break, tab or other control character, for a Reply and a No, then chat's text, until a capture of a menu's real field sets another; conditions of 300 characters on one line; 200 ids in a batch read; 50 ids in `?ids=`, the items' and the sessions'; 500 events per sync; 200 history items per page; a said line cut at 200 characters, a task at 80 and a `substate_detail` at 200; a last response cut at 64 KiB and DIGEST.md at 32 KiB; a steward's purpose at 500 characters.
- **CC-25.** The signature profile: the label `inbox`, `@query` covered, the fixed order of components and parameters, the strict header patterns, raw `r ‖ s`, a nonce cache filled only after verification.
- **CC-26.** Each call accepts exactly one key type; pairing signs with `pair:<sig key>`, and a rekey with `<device>.sig`.
- **CC-27.** The display digest's document (`v: 1`, fixed keys, `null` where absent) and the canonical form, RFC 8785 restricted to integers, with no normalization.
- **CC-28.** The audit link `hash_n = SHA-256(hash_(n−1) ‖ body_sha256_n)`, from 32 zero bytes.
- **CC-29.** The QR code as an `agentinbox://pair?…` URL.
- **CC-30.** The comparison code: SHA-256 of a fixed text, its first 8 bytes modulo 1,000,000.
- **CC-31.** Pairing states, with polling by sync's `device_pending`; the terminal's confirmation of the comparison code takes hera's factor again; every pairing uses keys never enrolled before (fresh ones after the first); `key_reused`; a 10-minute pending limit.
- **CC-32.** The development gateway and the Simulator declare themselves (QR `env`, `key_storage`, `platform`), and production refuses them. A Mac's Debug build pairs with the development gateway and its Release build with production, each under its own keychain service and store directory.
- **CC-33.** The tag and group derivations, the `group:` prefix, and the literal `health` group.
- **CC-34.** The webhook's notify and clear bodies, the script's patterns and mapping; Later with a random nonce never stored; Open as Home Assistant's `URI` action; a Positron notification with an empty title and the body `Positron item`.
- **CC-35.** The intake's secret header `X-Agent-Inbox-Secret`; its body with the source device's fields; the response's `notified` flag; the automation's two fallback lines.
- **CC-36.** Every nonce failure is a 409, answered with a replacement notification, but for a nonce already used, whose first use said whatever there was to say.
- **CC-37.** R1's stdin and stdout, its statuses and reasons, its replay rule, its task-log line, and the label rule: `expected_label` is the label as shown, compared after the same normalization the gateway's join uses, a wrapped pane label matching as a prefix.
- **CC-38.** R2's `submit` entry, its statuses, the turn row's four new columns (`wait`, `wait_at`, `sent_at`, `hold`), and app turns kept off Discord but for the final line.
- **CC-39.** The launcher's list of data constants (`TASK_LOG` among them, R1's), so that the approved copy writes to the live stores; its subcommands, with `capabilities` read-only everywhere and the development fleet's `init-stores`, `dev-register`, `dev-bind`, `dev-later`, `dev-scan` and `dev-tick` refused on live data, each run with Discord stood in; and the copy's files, the six modules with `command_judge.py`, `turn_reader.py` and `heartbeat_wake.py` where the approved commit holds them.
- **CC-40.** The steward's version line `Text version: <n>`, the integer `text_version`, a gate at 1 or more, S2's line `closed <q-id> D-<n>, nothing applied`, and both relay labels accepted in DECISIONS.md.
- **CC-41.** Refresh by files: `approved.json`, `request.json`, `devices.json` and `results/`, with the vocabulary of causes.
- **CC-42.** The `AIBuildCommit` key in `Info.plist`, and `build=dev` for development builds.
- **CC-43.** The health snapshot's fields, the fleet's three sources among them, the counts, and how the freshness line and the Fleet's header line are built from them.
- **CC-44.** The vocabulary as fixed strings, composed by the gateway in hera's local time zone.
- **CC-45.** The direct route: every session the catalog lists, hera's and the remotes', takes John's text through agent-deck's `session send` with `--require-input-prompt`, named `conductor` on the wire (`chat.route`, `escapes.chat.via`, the source); `POST /v1/chats` opens any such session's chat, out of the stream until John sends in it or the agent writes; a working Claude session takes the message into its composer's queue (`delivery: queued`), which counts as sent, `Queued; the session is working`; a send that agent-deck refuses before typing leaves the message Not sent, its line by agent-deck's `delivery` and `error`, with Send again; the discussion route stays for the chats the director has bound.
- **CC-46.** Chat on an item is held, op `chat`, only where it types into a menu or a dialog (`router-chat`, `no-then-chat`), bound to the display digest, its 202, and a replay's, carrying `chat_id`; elsewhere it is unheld and returns 200. A body whose form does not fit the item's current via is 409 `item_changed`, and so is a held Chat, as a Reply, while the router's row cannot be read or its snapshot marks no row for the via: that check comes after the via's body and the text and before the rate, and counts nothing toward the breaker. A held Chat's reply is read from a continuation baseline; a No, then chat's text becomes John's message only once the router records; and neither a Reply nor a held Chat waits in the outbox.
- **CC-47.** R6 and R8 on R1's app path: the ops `text`, `chat` and `no-then-chat` with `body`; the snapshot's `escapes` and `one_time` marks; the reasons `no_text_path`, `draft_mismatch` and `always_allow`, with the receipt and the item state each gives; `body_typed`; a draft that does not verify cleared and never entered, its row back to `pending` with no `submissions` row; no part of `body` in the row's `result`, the task log, stdout's `response` or Discord; an `op` echoed on stdout; and the markers `APP_OPS`, for the ops, and `APP_ONE_TIME`, for R8's one-time answers.
- **CC-48.** The gateway learns R1, R2, R6 and R8, and R2's handover, from the approved copy's six markers by the launcher's `capabilities`, R8's one-time answers (`APP_ONE_TIME`), its No, then chat (`APP_OPS`) and the handover (`APP_HANDOVER`) each by its own, fails closed, and shows them in health.
- **CC-49.** The Mac: platform `macos`, the pairing body's and the roster's `roster_guard`, a link opened or pasted for pairing, the Mac's build report from `embedded.provisionprofile`, and presence from clicks and key presses.
- **CC-50.** A Reply's and a No, then chat's text is one line of at most 2,000 characters, and a line break, a tab or any other control character in it, as John sent it, is refused `one_line`, after `empty_text` and `text_too_long`, which are judged on the sanitized text; a text that is exactly its field's own placeholder is refused `placeholder_text` after them. The text then goes with its ends trimmed and each run of spaces made one (C3.3, C8.8).
- **CC-51.** The fleet's snapshot: `sources` with each refresh period, `hosts` with `listed`, `archived` and hera's `mail_paused`, `sessions` with their word, reason, role, open items and chat, each steward's own fields under its Conductor's `steward`, and `topics` from `agent-mail channels`, read from the right; `fleet_rev` moves on any change but the times of reads and activity.
- **CC-52.** The `fleet` frame is `{fleet_rev, at}` alone, at most one in 10 s; a device that shows a fleet view reads the snapshot again on any revision other than its own, and every 30 s while it shows one; it judges grey against the snapshot's `at`.
- **CC-53.** `GET /v1/sessions?ids=`, the on-screen read, is the only signal of which rows are on screen: a session's last response is read for it at most once a minute, at most 4 remote reads and 8 on hera at once, and the call waits at most 5 s.
- **CC-54.** `GET /v1/sessions/{session_id}`: the session's row, its said line, its doing line and its whole last response as Markdown, read again when the cached read is 10 s old; 404 `session_not_listed`.
- **CC-55.** `GET /v1/stewards/{name}`: the steward's Conductor under `conductor`, its members, its five newest decisions and, with `digest=1`, DIGEST.md; the steward's `paused` read from S4's stamp, nothing shown while it is absent.
- **CC-56.** The status word: nine values in a fixed precedence, each with its reason codes and fixed lines; R2's readiness rule for Working and Idle, a remote's by its `substate_detail`; the doing line, which shows only the kind of a shell, a monitor or a watcher.
- **CC-57.** The summary: one notification for the blocking items that get none of their own, with a tag and a group derived from the literals `summary` and `group:summary`, the title `Agent inbox`, Open to the stream, a host named only when all its items share it and none is Positron's, and the result `summarized` on each item that joined it.
- **CC-58.** The notification's composition: the title's kind label and risk mark, the body's four parts with the default line's four forms, an answer button's title within 24 characters, the fit rule (a body of 1 to 1,500 characters with no tab, a webhook body of at most 3,000 bytes), the line of an item that does not fit, a replacement's line held to the same measure, and the ten rows that fix the buttons, their order and their flags; no Reply button on a card; every fixed word a line of C11.11.
- **CC-59.** The intake's order, with the body's shape after H2, a `user_id` of `null` failing H3, the iPhone's check, `ha_device`, after H3, and a mismatched `action_data` tag judged at H4; the three nonce codes by the nonce's state, a used nonce answered with no line; the checks that follow H6 by the nonce's kind, an answer's, a chat message's, or a mark's; `notified` `true` for every refusal from H5 on, and absent from CC-1's 404s; and what an accepted answer calls, by its nonce's kind.
- **CC-60.** A report's checks and its reading: `rate_limited` raises `ha-limit` only when its detail holds `rate limit`, else it is read as `notify_failed`; `invalid_call` is logged by the names of the fields refused; and the episodes of the four `ha-` notices, `ha-refused` among them, open on a refusal for the secret, the host or the user and ended after 24 hours without one; `ha-down` is cleared, and `ha-limit` and `ha-refused` are settled, their notices left until John reads them.
- **CC-61.** The store's `ha_nonces` and `notifications` tables; a nonce issued at each attempt and never stored, and consumed by an update that names its hash, its tag and its choice; only the newest body under a tag has working buttons.
- **CC-62.** `gateway.toml`'s seven `ha_` keys, the notifier off with none and the file refused with some; the webhook's address in the login keychain item `agent-inbox-ha-webhook`, a file in development; and its transport: `https` pinned, the pin checked after the handshake and before the request is written, or verified by Python's default authorities, and plain `http` only to a private LAN address and only with `ha_webhook_http` `true`.
- **CC-63.** The pseudo device `ha`: the answers row, no hold, the iPhone's rate buckets, the audit's `ha-answer` record with `device_id` `ha` and the iPhone's id in its body, `app:ha:` rows judged by the answers the gateway holds, the breaker's count of refused answers alone, and the revocation of the device that `ha_iphone` names.
- **CC-64.** The policy's numbers: the 20 s debounce, 60 s of presence, the 180 s window with five places, each taken when a notification falls due, the modes from 300 and from 450 with one summary in 3,600 s, and the count that begins again at midnight UTC; the debounce and the presence hold kept across a restart; nothing posted for what was already in the stream when the notifier turns on; which items an outage concerns; a changed item's fresh notification, passive and counted, for a card whose buttons carry nonces; what goes out in every mode.
- **CC-65.** The queue that holds no nonce, its retries, `ha-down`'s two conditions with 120 s and 600 s, `ha-unsent`, withdrawal by a replacement and a clear at a close, which C7.9 defines against C1.4's states, and an outcome's line with none; and the development fleet's fake Home Assistant, which validates by the package's own template, with `jinja2` and PyYAML as development dependencies, records each call, and taps and reports as the package would; a chat's Reply and Done for now run through it in the gateway's tests alone until R7.
- **CC-66.** The freshness line's two segments for a limited notifier, `Notifications limited to summaries: {n} of {limit} today` and `Notifications limited to health notices: {n} of {limit} today`.
- **CC-67.** Withdrawal's eight rules in their order, and the seventh, the transcript watch: a `question` read, triggered by the catalog and made at least once in 60 s, at most four in a tick; an item whose `tool_use_id` a read that was not held no longer shows pending, its row still `pending`, leaves as `Answered in the pane` with no option named, its winner the pane with no choice; a held or failed read proves nothing.
- **CC-68.** The pass result's pages in `deliver_attention`'s order and under its keys; a held key as a `page:` notice whose `native.kind` is `held`, made from `held_keys`, standing while `recovery_holds` carries its hold and cleared with `Hold ended {time}` on a clean pass that carries it no more.
- **CC-69.** S1's record, `questions/<q-id>.json`: seventeen keys with their types and bounds, written to a temporary file and renamed in the closing call that writes STATUS, rewritten when its line changes and when the question closes; `questions/` cleared at a new topic, and a record opened before `topic_since` passed over; validated field by field, a missing or malformed record leaving the item as it is made without one; what it fills (descriptions, the recommendation, `blocks`, `time_sensitive`, protection raised, a default where the row gives none, the line where none was captured) and what stays the ledger's; S1 and S4 as text version 2, pinned by the helper's self-test (S5).
- **CC-70.** The decision-89 signal: a line counted only when first read in an open record whose file was no more than 120 s old, of a steward that had read S1; missed when no pass has paged it 600 s after the gateway first read it and a clean pass has since read the steward's location, its record still read open, and counted no more when its record closes before it has a page or is judged; paged twice when its pages have two keys; kept in `steward_lines` without text and reported by `agent-inbox report` alone, from the store alone.
- **CC-71.** `inbox-declare`, a script of this repository: its flags, its exits 0, 2, 3 and 4, the id it prints, the caller found by its descent from a tmux pane's process, the spool `~/.local/state/agent-inbox/declarations/` with one file of mode 0600 for each record, renamed into place, and the record's thirteen keys with their bounds; hera's spool alone is read.
- **CC-72.** What the gateway accepts: a record validated field by field and bound to the one session of hera's listing with its `tmux_session`, a conductor's refused; at most 600 s of waiting and four waiting records a session; the session's next ask deciding it, a menu's card or a completed response confirmed by a `question` read; word for word as the director's `prose_text` reads both texts; a menu's card decorated and no second item made; prose with options as an `ask:` poll, and prose without as the session's chat, the one way a chat becomes blocking; one wait kept to one row; each declaration that makes a chat notify an arrival of its own; at most one item of a session time-sensitive by declaration, judged at acceptance before that tick closes any; the response that asked known again by the reader's `request_id` and `message_id`, never by `content_version`, which names the transcript's file; ids and the names of contracted fields alone in the log.
- **CC-73.** A declared poll's answer by the direct route: the option's label typed at the session's prompt once the response that asked is still the session's last, `recorded` when submitted, `uncertain` when queued or unknown, `Not sent` when nothing was typed, and never sent again; the item pinned in its session's chat as a menu is, and closed as `Answered (text)` by a message of John's, its winner then that message's device, and no winner known when the session moved on, ended or asked again; and the fleet's two instruction paragraphs, F1a and F1b.
- **CC-74.** The handover of what the chat showed: `shown_message_id` on a message's and a Send again's body, the newest agent message the chat listed at the tap, `null` for none and a missing key accepted; the gateway's capture at acceptance, in the director's own name for a question (`opening:`, `answer:`, `later:`, `shown:` or `other`), its own newest agent message for a body without the key and for a notification's reply, but never a message shown after a hold, which `shown_message_id` alone names, such a capture being `other`; `shown` at `discussion-submit`, by one pattern, only while the copy carries `handover`; `turn_shown`; a turn that has it bound by identity, to the surface's newest question only where that is the message handed over or has its request and its words, and else held under `SUPERSEDED` or `NOT_THIS_DISCUSSION`, and after a hold that followed a send only where the question named was made after the moment that the held turn came into its hold, `turns.held_at`, as that hold's own shown message is, a later hold's shown message, a later message or the answer to a reply made since, and else held `NOT_SHOWN`, a turn without it keeping the 20 s rule and being put to nothing at all after such a hold; later messages and messages shown after a hold read from `surface_messages`, `shown_messages` and their receipts and shown in the chat once every receipt is done, an equal shown message making none, but the one shown for a hold that followed a send, known by its digest, `sha256(event + "\n" + context)[:16]` over the held turn's event and the message's words, which always joins the chat; the log line `handover.held`; and in development the launcher's stand-in for Discord, `dev-bind`'s main-channel surface, `dev-later`, and `dev-fleet later`'s `--unposted`, by which the fleet shows a message after a hold that repeats none of the chat's.
- **CC-75.** A reply under a message that the director does not hold goes by the direct route (John's decision of 2026-11-15, which takes the place of the ruling that held it): in a chat whose route is `discussion`, while the copy carries `handover`, a message, a Send again or a notification's reply whose capture is of the kind `not_directors`, the message named being an agent message of the chat that came by none of the director's rows and the chat's newest agent message at acceptance, and for a notification's reply its ask the item's, is typed at the session's prompt under the direct route's own checks, with `binding` `null` and nothing submitted to R2; the kinds `not_newest`, `none`, `unknown` and `unnamed`, each handed over as `other` and held by the director as before; the route settled before its checks and kept on the write's row, a replay judged by that row; one writer at a time, the direct route typing nothing into a session that a discussion binds while a turn of its discussions is `received`, `submitting` or `waiting` or a discussion message of the gateway's own is on its way, the message then `held_unsent` with Send again; withdrawal's rule 5 knowing the request of every send of the gateway's own; and `handover.held` counting the director's holds alone.
- **CC-76.** The listener mode and its four keys: `listen`, `addresses` by default or `loopback`, one plain HTTP listener on 127.0.0.1 with no TLS identity, `lan` and `wg` then neither required nor read; and `origin`, `web_root` and `forwarders`, each in its form, which stand only with `listen = "loopback"`, required there in production and defaulted in development; `forwarders` none to 4 addresses in both, the empty list being production's where hera's nginx is the one proxy (John's decision of 2026-11-18). And the listener's own authority (C0.7): in `loopback` mode a request is served only where its one `Host` is `127.0.0.1:<port>` or `localhost:<port>` for the port the gateway listens on, the bare names at port 80, compared once lower-cased, and an absolute target's authority the same; every other is 404 `not_found` before every cap, limit, latch, route and check, with nothing counted; hera's nginx sets that `Host`, and a page under a name that its resolver points at 127.0.0.1 cannot.
- **CC-77.** The client's address in `loopback` mode: read from the end of `X-Forwarded-For`, whose last entry hera's nginx writes, and from a loopback peer alone; the last entry where `forwarders` is empty, hera's nginx being the one proxy, as in production (John's decision of 2026-11-18); with a further proxy in front, which sets the header and to which hera's appends, the entry before the last where the last is an address of `forwarders` and one stands before it, else the last; each read as an address, IPv4 or IPv6, an IPv4-mapped one as the IPv4 address it maps and one with a zone as none, the client's the chosen one's canonical text, and the peer's own where one is no address or the request has no header; the limits before authentication and H2 by it, the limits by an IPv6 client's /64 and H2 by the address whole, 300 a minute, bursts of 60 and four bodies in flight as before; a production request with no header logged once as `proxy.no_forwarded_address` and shown by health's `proxy` until the next start, but for one that carries a `Sec-Fetch-Site` header and not `origin` itself as its one `Origin`, a browser on hera speaking for itself, and one of `/v1/ha/*` (CC-82), which turn nothing and are not logged, so that a dropped header shows at the client's first POST and a GET alone shows nothing; and nothing of it a bar to a process on hera or, where there is one, on a machine that `forwarders` names. And the limit for each device (C3.1), which no header moves: in `loopback` mode 600 signed requests a minute with bursts of 120, counted once a request is verified and its nonce taken, whatever address it came by; one beyond 429 `rate_limited` with its `{n}` and `retry_after_s`, spending nothing; a device's two keys one count; a `pair:` key no device's and not counted; kept in memory; the paced reads of C3.2 beside it; and none in `addresses` mode.
- **CC-78.** The static routes of `loopback` mode: thirteen, each explicit, the client's eight pages, which serve `index.html`, `/sw.js`, `/manifest.webmanifest`, `/build.json`, and one name's depth under `/assets/` and `/icons/`, each with its type by its extension, `Cache-Control` `public, max-age=31536000, immutable` for a file of `assets/` and `no-cache` for every other; served unsigned to GET alone, told by the route's canonical path, and none in `addresses` mode; no catch-all, every other path a call that is 401 `signature_missing` unsigned; a bundle serving its four root files and the named files of its two directories, each a regular file under its resolved root; `build.json`'s form, `bundle` and `files`; production's bundle read once and whole, its start refused without a whole one, and development's looked up at each request. And the headers on every response of the mode, a refusal's and the stream's included: the five security headers, each with its exact value; `Strict-Transport-Security: max-age=31536000` under an `https` origin on a request that carried `X-Forwarded-For`; `Cache-Control` `no-store` on everything but a static route's 200; `X-Accel-Buffering: no` on the stream; no `Server` header; no proxy adding a header; none of them in `addresses` mode, which keeps aiohttp's `Server`; and the one residue, aiohttp's bare 400 for a request its parser refuses.
- **CC-79.** The platform `web`: its link, `<origin>/pair#<code>`, the one-time code in the fragment, with a development gateway's loopback link beside it where its `origin` is another; comparison code v2, over the code, the key and the origin; and vector P2. Its body: taken by a gateway in `loopback` mode alone, as every other platform's is in `addresses` mode alone; `key_storage` `webcrypto`, `roster_guard` `none` in so many words, `name`, `roster_key` and `rekey` null, and `origin`, the page's `location.origin`, one of the origins the gateway accepts exactly as written; neither `webcrypto` nor the guard `none` on any other platform; each else 400 `malformed`; then its checks in their order, the code, whose row must keep the terminal's name, the key a point, the signer, and the key never enrolled, with neither of production's two refusals. The device: named at the terminal, awaiting the terminal alone whatever the roster holds, approved by no device and approving none, with no rekey; its one key, `sig`, a non-extractable WebCrypto key; its `roster_key_sha256` null and its guard `none`; its `<device>.roster` naming no key, 401 `unknown_key`, and the three roster calls answering its `sig` key 403 `roster_required`; and the terminal's question for it, `Confirm on Phone Safari (web, no roster key): 239 620 matches? [y/N]`.
- **CC-80.** The build's third form: a web device's `build` is its bundle's id, 64 lowercase hex, with `profile_expires_at` null, in its pairing body or null there, and as `build=` on every sync with no `profile_expires`; taken from a web device alone, as a commit or `dev` is from every other alone, each else 400 `malformed`; judged by no approval, raising no `build-unapproved`, and left out of health's `builds[]`.
- **CC-81.** Health in the web mode, and the gateway's commit: C10.1's snapshot gains two keys, last and in this order, `web`, `null` in `addresses` mode and in `loopback` mode `{"bundle", "origin"}`, the id of the bundle that the gateway serves, `null` where it has no bundle or the bundle no id, and `gateway.toml`'s `origin`; and `proxy`, `null` in `addresses` mode and in `loopback` mode `no_forwarded_address` once a production request has carried no forwarded address, until the next start, else `ok`; a page learning of an update from a `web.bundle` that is not its own; and `notifier.push` the web push plan's. And `gateway.commit` of an install that is no git checkout: the environment variable `AGENT_INBOX_COMMIT` where it is set and is exactly 40 lowercase hex characters, which a packaged gateway's unit sets, read before git is asked and in both modes and both environments; otherwise the commit that the code's own directory is checked out at, `null` where git cannot tell; a value set and out of that form, the empty text included, ignored and logged once, as `health.commit_ignored` with no field, the value never logged; read once a process.
- **CC-82.** Home Assistant's calls in `loopback` mode: `/v1/ha/*` served on the one listener, 404 `not_found` while the notifier has no configuration, and, before H1, with no strike and with health's `proxy` left as it was, to a request that carries a `Sec-Fetch-Site` header or, in production, no `X-Forwarded-For` header, the two marks of a call that a page in a browser on hera could have made (C7.3); the calls' addresses, `https://<origin's host>/v1/ha/answer` and `/v1/ha/report`, verified against John's root and carried through hera's nginx; H2 by the client's address (C0.7, CC-77), as in `addresses` mode, where that address is the peer's; `ha_host` then Home Assistant's address as hera's nginx sees it, or as a further proxy in front sees it where `forwarders` names one; H2 then a bar to the machines of the LAN other than hera and those that `forwarders` names, and no longer to a process on hera or on one of those, which H1 still stops; and the development fleet's `dev-fleet tap` and the fake's reports posting to `http://127.0.0.1:<port>` in plain HTTP, no certificate verified and no `ca.pem` read.
- **CC-83.** The breaker's reset at the terminal (the design of 2026-11-16, 5.6 row 15 and 16.3 item 1): `agent-inbox breaker reset`, with no argument and in both listener modes, the reset that a web device's gateway has, a web device having no roster key; a breaker that is not tripped said first, with the factor not asked; then hera's factor, without which the breaker stays tripped; then the reset, its record's `by` `terminal`, its `verdict` `accepted` and no signature in it, and the line that names the trip's time and cause; exit 1 for each of the first two and 0 for the reset; no gateway serving needed, the serving gateway following the reset by the count of resets that the store keeps and every reset moves in its own transaction, read again before each count toward a trip and at each read of the breaker, where the typed operations and the strikes it holds toward a trip are forgotten, whatever it had read of the breaker before; and the kill switch not touched (C3.6).
- **CC-84.** The read by tag (the design of 2026-11-16, 5.6 row 17): `GET /v1/items?tag=<tag>`, a third form of the items read, signed with the `sig` key, which returns `{"item": Item}`, the item that the store holds under that tag, in any state; in the snapshot form, `context` null and a Positron item's text set withheld, so that the calls which return a Positron session's words stay C1.6's six; the query naming exactly one of `state`, `ids` and `tag`, and a `tag` given twice, given beside either of the others, or not 16 lowercase hex characters 400 `malformed`, spending no read; then one item read spent, the item reads of C3.2's budget now four, and 429 `rate_limited` beyond it; then 404 `unknown_tag` for a tag that is no stored item's, the summary's among them; and served in both listener modes.
- **CC-85.** The notification's link from `origin` (the design of 2026-11-16, 5.6 row 14 and 10.1): in `loopback` mode `<origin>/item/<tag>` for an item's notification and for every replacement of it, and `<origin>/stream` for the summary, as the body's `url` and its Open button's `uri`, `origin` the gateway's own (C0.7), a development gateway's loopback origin as any other, each a page of the web client, which finds the item by its tag (CC-84) and opens the stream for a tag it does not find; with no origin, as in `addresses` mode, the native links `agentinbox://item/<tag>` and `agentinbox://stream`, as before; and C7.2's 3,000 bytes, a card's and a replacement's line's alike, measured with the link that is sent. The package's pattern for the link holds production's origin as a literal (C7.2's row for `url`), so that the script refuses every other address, the native link among them, and John pastes the package again when the origin changes; the development fleet's fake Home Assistant reads a link by the pattern of its own configuration's origin, `<origin>/item/<tag>` or `<origin>/stream`, and with no origin by the native link's, every other pattern the package's own (C4.6).
- **CC-86.** The iPhone as any active device (the design of 2026-11-16, 5.6 row 13): the notifier works while the device that `ha_iphone` names is `active`, and its platform is not asked, in development or in production (C7.7, C4.6); in the web mode that device is the pairing of the phone's browser, a `web` device, the one a notification's link opens (C7.1) and the one whose revocation stops Home Assistant's path; the key keeps its name (C7.6); and `agent-inbox pair`, when the older entry it revokes was that device, says on stderr that Home Assistant's notifications are off until the key names an active device (C6.1); and health names that device, `notifier.device` (C10.1).
- **CC-87.** Web push's configuration, whole or absent (C7.10; the design of 2026-11-16, 10.2): `push_contact` in `gateway.toml`, a `mailto:` or an `https:` address of at most 254 characters, the VAPID `sub` that the push services see, which stands only with `listen = "loopback"` (C0.7) and with which web push is on; the VAPID key, 43 characters of base64url that hold a P-256 private key's scalar, read once at the start and only with `push_contact`, in production the keychain item `agent-inbox-vapid-key` and in development the file `vapid-key`, mode 0600, in the state directory; a key that cannot be read or is out of its form stopping the start, by a sentence that never holds the key; `agent-inbox vapid new`, which prints a new key and writes nothing; and the key in no log and no audit record.
- **CC-88.** The push message (C7.10; the design of 2026-11-16, 10.2): its payload, compact JSON of at most 3,000 bytes, `{"v", "kind", "tag", "title", "body", "level", "path", "badge", "at"}` in that order, `kind` one of `item`, `replacement`, `summary` and `test`, its title and body the ones composed for Home Assistant's notification of the same item, a Positron item's only `Positron item` (C1.6), `path` `/item/<tag>` or `/stream`, and no button, nonce, item id or other link in it; its encryption, one `aes128gcm` record of RFC 8291 for each push, under a fresh P-256 key and a fresh 16-byte salt for each message, from the subscription's `p256dh` and `auth`, so that the push service reads none of it, its plaintext at most 3,993 bytes, and the gateway's encryption held to the RFC's own Appendix A (C12's W1); and its token, RFC 8292's VAPID JWT, signed ES256 with the VAPID key, `aud` the endpoint's origin, `exp` 12 hours on and `sub` `push_contact`, sent as `Authorization: vapid t=<jwt>, k=<public key>`, one token for each audience, reused for an hour, from which a push service learns `push_contact` and the public key; and the addresses it may go to, an endpoint in its form, `https://`, a host of lowercase labels with no user, port, capital or final dot, `/` and a rest of printable ASCII without `#`, 2,048 characters at most, whose host is `fcm.googleapis.com` or `updates.push.services.mozilla.com` or ends in `.push.apple.com` or `.notify.windows.com`, the rule asked when a subscription is taken and again before every send, an endpoint out of form `malformed` and one of another host `push_host_refused`, and the development gateway also taking its fleet's fake on loopback over `http`; and the call, one `POST` of the message to the endpoint as it stands, with six headers, `TTL: 86400`, `Topic` the tag, `Urgency` `high` for `active` and `time-sensitive` and `low` for `passive`, `Content-Encoding: aes128gcm`, `Content-Type: application/octet-stream` and `Authorization`, one attempt of at most 10 s, no redirect followed, the response's body not read, 201 the only acceptance, 404 and 410 a subscription that is gone, and a 429's `Retry-After` read as whole seconds alone, 86,400 at most.
- **CC-89.** A browser's push subscription (C7.10; the design of 2026-11-16, 10.2): four calls, each signed with the device's `sig` key and each of the signing device's own subscription, `GET /v1/push`, which returns `{"vapid_public_key", "subscription"}`, the subscription as `{"host", "endpoint_sha256", "created_at", "last_ok_at", "state"}` or `null`, its `state` `ok`, `failing` or `expired`; `PUT /v1/push/subscription`, which takes `{"endpoint", "p256dh", "auth"}` and its `write_id` (CC-96), refuses in the order 400 `malformed`, 409 `push_off`, 422 `push_host_refused`, makes or replaces the device's subscription, its queue and its cards going with the one replaced, and returns the `GET`'s body, the same subscription put again changing nothing; `DELETE /v1/push/subscription`, which names its `write_id` in its query (CC-96), removes it and returns 200 `{"subscription": null}` whether one stood or not and whether web push is configured or not; and `POST /v1/push/test`, which takes `{"write_id"}` (CC-96), refuses in the order 400 `malformed`, 409 `push_off`, 422 `no_subscription`, 429 `rate_limited`, the last for a second test within a minute of one that was queued, a refusal spending no minute, and returns 202 `{"queued": true}`, one `test` message queued for the device, which goes at the notifier's next step, counts nothing toward the day and leaves no card's row; the endpoint a bearer address, kept in the store alone, of which a response and an audit record say its host and its SHA-256 and nothing else, and a log line no more than they; and the two audit records, `push-subscribe` and `push-unsubscribe`, with `device_id`, `host` and `endpoint_sha256`, the second with `why`, one of `device`, `replaced`, `revoked`, `key` and `expired`.
- **CC-90.** The carriers (C7.8; the design of 2026-11-16, 10.3): one policy decides and each carrier that is on delivers by itself, Home Assistant and each device that holds a push subscription; a due item's card queued for each carrier; a join by the decision writing the item's `notified` as before and giving each push device a row `summarized` and a summary of its own, which counts that device's joined items, is `passive` within 180 s of that device's last and in the mode `health_only` goes to it at most once in its own 3,600 s (`meta.push_summary_owed`), and is never cleared; a re-page decided once, where any carrier has given the item a card of its own, and sent to each carrier whose own card stands; a carrier's outage its own, which concerns the decision only while every carrier that is on is in its outage or within 180 s of its return, a carrier that is out while another delivers taking no first card of a blocking item, which joins that carrier's summary and no other's, with time-sensitive cards, re-pages and replacements left queued for it; the notice of a carrier's own outage, `ha-down` or `push-down`, never queued for that carrier, carried by the other where it is on and sent nowhere with one; what one decision queues for the push devices sharing one number of `meta.notify_decision`, and the day's count Home Assistant's own while it is a carrier; a device that subscribes while the notifier is on sent nothing that fell due before; and a close dealt with by each carrier itself, once, where its own card may stand (C7.9): Home Assistant's by its line and its clear, and a push device's, whose own row reads `sent` or `replaced`, by the line alone and never a clear; and web push alone a whole configuration (C7.10), the notifier on while any carrier is on, the day's count then each decision once, at its first acceptance by any device, with `notifier.state`, `since` and `device` in health Home Assistant's own and `sent_today` and `mode` the day's (C10.1); and the turning on's device, the one that `ha_iphone` names while Home Assistant is a carrier and the word `push` while web push is alone, a change between them a turning on, which, as every turning on does, drops the push devices' queues and forgets the summaries they were owed, their cards standing (C7.8).
- **CC-91.** The push carrier's answers, its outage and its health (C7.9, C7.10, C10.1; the design of 2026-11-16, 10.2 and 10.3): each device that holds a push subscription has its own queue, sent in order and one at a time; 201 the only acceptance; a message not accepted, by any other status, by no answer or by an error of the gateway's own, keeping its place and tried again after 5, 10, 20 and 40 s and then every 60 s, a 429's `Retry-After` kept where it is longer, while every other device's queue goes on; a 404 or a 410, and a stored endpoint that may no longer be called, ending the subscription, its `state` `expired`, its queue and its cards deleted, with a `push-unsubscribe` record whose `why` is `expired`; a device's own outage, kept with its subscription, open once the message whose turn it is has gone unaccepted through 120 s, its `state` then `failing`, the device's queued first cards of blocking items joining its summary at the opening, and ended by the device's first acceptance or by its queue left empty; a start making every row due and opening no outage; the notice `push-down`, open while at least one device holds a subscription and every one that does is in its outage, its time the latest of their first failures; `notifier.push` in health, `{"state", "devices"}`, `off`, `ok` or `down`, beside `notifier.device`; and the log lines `push.post_failed`, `push.expired` and `push.endpoint_refused`, which hold the device, the endpoint's host at most and a status or a cause, and never the endpoint, the token or the payload.
- **CC-92.** The development fleet's fake push service (C4.6; the design of 2026-11-16, section 11): `agent-inbox --env dev dev-fleet push`, which serves it on `http://127.0.0.1:7446`, or with `--port <n>` on that port, `POST /push/<token>` alone, until Ctrl-C; a subscription of its own by `--new`, in a browser's `PushSubscription`'s shape, whose private key it keeps; `--port <n>`, 1 to 65535, which goes with `--new`, where it is the port the endpoint names, or with none of the three flags, where it is the port the fake serves on, and is refused with `--answer` and `--calls`; its three files in `<state>/fleet/push/`, `subscriptions.json`, `answer.json` and `calls.jsonl`, each mode 0600, of the development state directory alone and removed by `dev-fleet reset`; its checks in one order, the token 404, the content encoding and the `TTL` 400, the VAPID token 403, verified under the key it names for the fake's own audience, the body 400, opened with the subscription's keys, and the payload 400, a JSON object; its four answers to a call that passes them, 201, or 404, 410 or 429 by `--answer`, a 429 with `Retry-After` by `--retry-after`; its record of every call, with the payload in the clear and no `Authorization` value, printed by `--calls`; the development gateway taking its endpoints over `http` (C7.10's Hosts); and no real push service ever called from development.
- **CC-93.** The development fleet's forms of `dev-menu`'s menu (C4.6): `agent-inbox --env dev dev-fleet menu <title>`, which opens a fresh menu or dialog on a fixture session that has answered its own, in the session's own form or, by one flag at most, one of its forms; and `--form`, dev-menu's two-question form, one AskUserQuestion call drawn as Claude's multi-question dialog, a tab for each question and then the review, each a router row of its own that the stand-in's next pass registers, the gateway serving one item at the step of its newest row (C1.2's Form), the pane's step kept in the session's live state, by which the pass names the question, an answer to a step keyed into the pane by R1, and the review's Submit writing the call's one result; and `--seven`, dev-menu's menu of seven options and Claude's two rows after them, one AskUserQuestion call that names the seven, which stands in for the tools that ask more than the four that Claude's own takes.
- **CC-94.** Development's repository for the router review (C3.2, C4.6): `agent-inbox --env dev dev-fleet review`, which keeps a stand-in for the conductor's repository under the development state directory, `<state>/review/conductor.git`, a bare repository that borrows the conductor's objects by git's alternates, so that nothing is written in the conductor's repository; each run adding one commit by plumbing, with no hook and no signature, on the stand-in's head where the approved commit is an ancestor of it, or is it, and else on the approved commit, one line more at the end of `director/notify_discord.py`; the line of JSON it prints; the stand-in made whole or not at all, built aside and renamed into place once its commit stands, by one run at a time under a lock, so that a run refused or failed leaves none; the development gateway's review, a device's approval, health's count and `approve-router` reading the stand-in while it stands, a repository with a commit at its HEAD and never a directory that is none, and the production gateway never; the copy still run by the conductor's own interpreter; and the stand-in left by `dev-fleet reset`.
- **CC-95.** The phone by its pairing's name (C7.6, C7.7, C7.8, C3.6, C6.1, C10.1, C11.13; John's decisions of 2026-11-17): `ha_iphone` naming the iPhone by its device id, as it did, or by the name of its pairing, a value in a device id's form being an id and any other a name, held to what `agent-inbox pair --name` would keep of it and refused otherwise by the key's name and the reason; under a name the iPhone the active device of the roster that carries it, and of more than one the one paired most recently, by `paired_at` to the second and then by the greater device id, read at each use through one reading by the notifier, the intake's device check, health's `notifier.device` and the terminal, so that a browser paired again under the name is the iPhone from its confirmation with no change of `gateway.toml` and no restart, and nothing is off for there being two; no active device of the name no iPhone, Home Assistant's path then off as with a device that is not active; what the name chose logged, `notifier.phone_chosen`, with the count of the name's active devices and the chosen id, once for a start and once for a change, a count of 0 and a `null` device where none carries the name; the audit's `iphone` under a name the id of the device that was the iPhone at the call's device check, or `null`; the iPhone's move between two devices of the name while the notifier is on no turning on, nothing settled, the queue kept by the step and by the revocation of the newer of two alike, and the cards kept, each whose buttons that revocation voided posted again; the revocation of the last active device of the name dropping the queue as a turning on does, so that a withdrawal queued then is made at the return; the same name the same phone at a turning on, whatever the platform of either pairing, across a time with the notifier off and across a time by push alone, whose turning on keeps what it ended of the phone's cards (`meta.ha_phone_cards`) for the turning on that finds an iPhone of the name again, which gives the rows back, posts again the card of each item that still waits and withdraws that of each item that closed meanwhile; under a device's id the rule of the pairing made again as it was (C7.8); and the terminal's line for the revocation of the last active device of the name, C11.13's second.
- **CC-96.** The id of a signed write that is no answer and no message (C2.4, C3.1, C3.3, C3.4, C3.5, C7.10; John's decision of 2026-11-23, J54; the web app's design, 5.5): `write_id`, a lowercase UUID v4 of the device's making, new for each write, in the body of More, Drop, a read, an unread and a batch of notices read, of Done for now, Digest and D-n undo, of the router's approval, and of web push's `PUT` and its test, and in the query of the two that send no body, the undo of a hold and web push's `DELETE`; one that names none in its form 400 `malformed`, with the body's shape, and so one that a record of the audit already names in the signing device's name, an id being spent by the first record made of it, a refusal's among them, so that the app makes a new id for every call and a write under an id that a sync has served is refused (the first review of the change); no idempotency key, nothing bound to it and no 202 carrying it; kept with the device in the audit's own column, `audit.write_id` (the store's version 12), by the records of that request, the write's own, accepted or refused, its hold's `hold-place`, an undo's `hold-cancel`, a subscription's `push-subscribe` and `push-unsubscribe`, and `push-test`, a record that a queued test did not write before; the router approval's records naming their device as `device_id`; served by a sync's summary beside `answer_id` and `message_id`, `null` where the record names none; written by the device into its journal before it signs, and held to that journal as an answer's id is, a record in the device's name whose `write_id` the journal lacks raising `stranger:<id>` under C11.7's one line, each id held to what the device signed it as, a write's, or an answer's or a message's (C2.4). The gateway and the page change together: a page of an earlier bundle names none and is refused every such write until it reloads.
- **CC-97.** The first record binds, and the last writes named (C0.5, C2.4, C3.1, C3.3, C3.4, C3.5; the fix wave of the web client's parity pass, 2026-11-27; the whole-branch review's finding G1 and its seat G's answer 3; John's decision J54): an `answer_id`, a `message_id` and a `resend_id` bound by the first record of the audit that names the id in the signing device's name, a refusal's among them, whose body keeps the hash of the binding tuple it refused, `binding_sha256`, once the request's body is read in its form; a request under an id that the gateway holds no accepted request for going on only as what that first record refused, and 422 `idempotency_mismatch` under a record of another call, of another tuple or with no hash, a body that could not be read in its form and an accepted write whose row is gone among them, recorded, with nothing held and nothing sent, and so too, since W7's Task 61 (2026-11-28), under an id that any record which is no refusal's names, though its first record be the request's own refusal, a refusal's record never spending an id; so that the sentence "a refusal binds nothing" no longer stands, and a request corrected in a part of its tuple goes under a new id. A chat opened without a hold, `POST /v1/chats` and `POST /v1/items/{item_id}/chat` in its unheld form, names a `write_id` in its body, `{"session", "write_id"}` and `{"write_id"}`, with C3.1's refusals, and its `chat` record names it with the device. `POST /v1/builds/approve` takes `{"commit", "write_id"}` and its `build-approve` records name the device and the id, as the router approval's do; from a device of platform `web` it is 403 `roster_required`, before its body is read. C0.5's id table lists `write_id`; C3.1's list of the calls that name none loses the three; and C2.4 says that an attempt under a spent or a bound id is refused, recorded and raises no alarm, and states presence as a limit, with its effect, the other limit being C3.1's, a refused request sent once more under its id. The store's version stays 12, which no machine had been given: its step from 11 makes two more indexes of the audit, of `answer_id` and of `message_id`, each led by the device. The gateway and the page change together: a page of an earlier bundle names no `write_id` for a chat it opens and is refused until it reloads.
