# Request: a vhost on hera for the agent inbox's production name

To the session that owns nix-config, the Macs' configuration. From the coordinator of the agent inbox's web app, the session that sends this file and takes its answer. Written on 2026-11-18. The file stands by itself: nothing else of the agent inbox's repository is needed to act on it.

It takes the place of `docs/requests/2026-11-17-production-route-hera.md`, the request for a route of `johnw.omlxProxy` on port 8447 that admitted Vulcan's address alone. John decided on 2026-11-18 that the agent inbox is served from hera under a name of hera's own, `https://inbox.hera.lan`, and not through a vhost on Vulcan. hera's nginx is therefore no longer the second of two proxies. It is the only one, and it is the edge that John's browsers and Home Assistant reach.

Answered on 2026-11-19 by the nix-config session, from a candidate branch of its own that was not published and not switched then. The five answers are recorded in `docs/first-use-runbook.md`, section C, step C1, with what each leaves to John; the table below was brought to them on 2026-11-27, at the close of the web client's parity pass, and the rest of this file is left as it was sent.

Placeholders, each written once here and used below as it stands. The settled values are written out: the name is `inbox.hera.lan`, and the gateway's loopback port is 7443, which this session chose on 2026-11-17 and which stays.

| Placeholder | Stands for | Who fills it | Value |
|---|---|---|---|
| `<cert_file>`, `<key_file>` | the two files from which hera's nginx reads the name's certificate and its key | this session names them (section 6, question 2); John puts the files there | named on 2026-11-19: `~/hera/inbox.hera.lan.crt` and `~/hera/inbox.hera.lan.key`, beside the key of `hera.lan`; nix-config has no renewal list for hera's certificates, so John renews this one by hand |
| `<sources>` | the sources the vhost admits | this session states them (question 3); John confirms them | stated on 2026-11-19, and John's to confirm: six single addresses and no other, hera's two listen addresses and Clio's four (LAN, WiFi, WireGuard and overlay, as that session's registry names them). The phone is not among them: the registry holds no address of the phone, and the module takes single addresses, so John gives that session the phone's WireGuard address before he pairs the phone |
| `<HA_addr>` | the address from which Home Assistant's calls reach hera's nginx, as `$remote_addr` reads it there | this session reports what it knows (question 5); John confirms it | proposed on 2026-11-19 and still unconfirmed: Vulcan's LAN address as that session's host registry holds it (`hosts.vulcan.ipv4.lan`), inferred from Home Assistant running as a service of that host. John measures it at hera or on Vulcan (the runbook's step C1 says how) and confirms it |

No address is written in this file.

## 1. What is asked

One virtual host on hera's nginx, `inbox.hera.lan`, with TLS on port 443, in front of the packaged gateway on hera's loopback, port 7443. It keeps every rule the route of 2026-11-17 kept, and it takes over the rules that the Vulcan vhost was to keep: it sets the client's address, it opens `/v1/ha/` to Home Assistant's address alone, it speaks HTTP/2 to the browser, and it logs nothing of a request. Five questions are answered back (section 6). The certificate and the DNS record are John's acts. Nothing is switched but by John.

The route asked on 2026-11-17 (`path = "/inbox"`, `port = 7443`, `origin = 8447`) is no longer asked, and port 8447 names nothing of the inbox any more. Where that route is already in nix-config, this change takes it out, and the answer says so: left beside the vhost it would be a second way to the gateway, held to none of the rules below. Where John wants it kept, he says so.

## 2. Background

- The agent inbox gateway is a service of John's on hera: an HTTP server, and the web page it serves.
- In production it is a packaged service, a launchd agent that this same session packages from the brief `docs/packaging-nix.md` of the agent inbox's repository (a request of its own). It listens with plain HTTP on hera's loopback, port 7443, and on no other address.
- John's browsers reach it as `https://inbox.hera.lan`, the production name: the vhost asked here. The port is 443, so that the page's origin is exactly `https://inbox.hera.lan`, with no port. The gateway's configuration names that origin, and each browser's pairing, Home Assistant's two addresses and every link a notification carries hold it.
- The Macs reach hera on the LAN. The phone reaches hera over WireGuard.
- Home Assistant, which runs on Vulcan, calls two paths of the same name, `POST /v1/ha/answer` and `POST /v1/ha/report`, from its `rest_command`s. They are how a tap on a notification's button reaches the gateway.
- Every API request is signed over its raw path and raw query, and the page's stream is one long response.
- The gateway serves a request only under the `Host` of its own loopback listener, and takes the client's address from the end of `X-Forwarded-For`.
- The page holds a key that answers as John. Whoever can serve a page under this name can make his browsers sign. So the vhost adds nothing to a response and logs nothing of a request.

## 3. The vhost

What the rendered server must hold, written as nginx's own configuration, since how hera's module renders a server that is chosen by name is this session's to settle (question 1). Where the module has a means of its own for a line, as `logRequests = false` is for a route's logs, the module's means is used.

```nginx
server {
    listen 443 ssl;                 # on the addresses that question 1 settles
    http2 on;                       # or as hera's nginx spells it
    server_name inbox.hera.lan;

    ssl_certificate     <cert_file>;
    ssl_certificate_key <key_file>;

    access_log off;
    error_log /dev/null;

    allow <sources>;                # one line for each source
    deny all;

    location / {
        proxy_pass http://127.0.0.1:7443;         # no URI part: the request target passes byte for byte
        proxy_set_header Host 127.0.0.1:7443;     # the gateway's own loopback authority
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        gzip off;
        proxy_connect_timeout 30s;
        proxy_send_timeout 3600s;
        proxy_read_timeout 3600s;
    }

    location /v1/ha/ {
        allow <HA_addr>;
        deny all;
        proxy_pass http://127.0.0.1:7443;
        proxy_set_header Host 127.0.0.1:7443;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        gzip off;
        proxy_connect_timeout 30s;
        proxy_send_timeout 3600s;
        proxy_read_timeout 3600s;
    }
}
```

Why each setting that differs from an ordinary vhost is as it is:

- **Port 443 and a name of its own.** The origin is `https://inbox.hera.lan` and nothing else. A server on a port of its own, as a route's is, would be another origin than the one the gateway is configured with.
- **`http2`.** Each open tab holds one long stream, and HTTP/1.1 allows a browser about six connections to an origin. It is left out if hera's nginx has it globally.
- **`access_log off`, and the error log discarded.** A request path names item and session ids, a search of the history carries John's words in its query, and nginx ends an error-log line with the request line. The gateway itself keeps no access log for that reason. This is what `logRequests = false` gave the route.
- **`allow <sources>`, then `deny all`.** hera's nginx is now the edge. The route admitted Vulcan's address alone; this vhost admits John's own devices, on his LAN and over WireGuard, and no other source (question 3).
- **`proxy_pass` with no URI part.** Every API request is signed over its raw path and raw query, so the request target must pass byte for byte. No path prefix, and no rewrite.
- **`Host 127.0.0.1:7443`.** The gateway answers 404 to a request under any other `Host`, the page's own name included, before it reads anything else of the request. A vhost that passed the name on, or another port, would show as a 404 on every path of the name.
- **`X-Forwarded-For $remote_addr`.** The header is set to the vhost's own peer and replaces whatever the client sent. hera's nginx is the only proxy, so its word is the client's address, and no other statement of it is trusted. The module's route servers append instead (`$proxy_add_x_forwarded_for`). The gateway reads the last entry of the header as the client, so an appending server would still name the right address; the set form is asked because it leaves nothing of the client's own writing in the header.
- **`proxy_http_version 1.1` with an empty `Connection`, `proxy_buffering off`, `proxy_cache off`, `gzip off` and the two timeouts of 3600 s.** The page's stream is one long response whose every frame must pass at once, and the gateway writes a comment line on it every 15 s.
- **No `add_header` anywhere.** The gateway sets the page's security policy itself, and a test reads it. The module's `proxy_redirect` and `proxy_cookie_flags` lines may stay if it writes them: the gateway sends no `Location` header and sets no cookie.
- **Plain HTTP to loopback 7443**, which answers 502 while the gateway is not running, as expected.

## 4. The `/v1/ha/` rule

`/v1/ha/` holds the paths by which Home Assistant calls the gateway. It is open to Home Assistant's address alone and refused to every other source.

- **Why.** Three calls of `/v1/ha/answer` with a wrong secret pause every answer of John's until he resets a breaker at hera's terminal. Any device that could reach the path could stop his answers.
- **The location's own `allow` and `deny` stand in place of the server's.** nginx passes the server's access rules down to a location only where the location has none of its own. So `<HA_addr>` need not be among `<sources>`, and no source of `<sources>` reaches `/v1/ha/`.
- **`<HA_addr>` is the address as hera's nginx sees it**: what `$remote_addr` reads there when Home Assistant's `rest_command` calls `https://inbox.hera.lan/v1/ha/answer`. Home Assistant runs on Vulcan. hera's `gateway.toml` must name the same address as `ha_host`: the gateway compares the forwarded address with that key and refuses any other. The key takes one unicast IPv4 address, so a call that arrived over IPv6 would have to be made over IPv4.
- **Every proxy line of the location `/` is written out again.** nginx inherits no `proxy_pass` into a location, and a location that sets one `proxy_set_header` inherits none of its parent's.
- **`X-Forwarded-For $remote_addr` on this location too**: it is the address the gateway compares with `ha_host`.

## 5. What the vhost must preserve

The rows are listed so that a later change to the module is held to them.

- [ ] The request target passes byte for byte: `proxy_pass` with no URI part, no path prefix, no rewrite.
- [ ] `Host` is set to `127.0.0.1:7443`, the gateway's own loopback authority.
- [ ] The three signature headers, `Content-Digest`, `Signature-Input` and `Signature`, and the body pass untouched.
- [ ] The stream is neither buffered nor cut: HTTP/1.1 to the upstream with an empty `Connection`, no buffering, no cache, no gzip, and no read or send timeout under 3600 s.
- [ ] The client's address is set in `X-Forwarded-For` from the vhost's own peer, not appended to what the client sent.
- [ ] HTTP/2 to the browser.
- [ ] No access log of this vhost, and its error log discarded.
- [ ] No `add_header`, and no header added by anything that hera's nginx applies to every vhost (question 4).
- [ ] Only `<sources>` are admitted.
- [ ] `/v1/ha/` is open to `<HA_addr>` alone, and is proxied with the same lines as every other path.
- [ ] Plain HTTP to loopback 7443, and to no other upstream.

## 6. The questions to answer back

Each is answered with the answer to this request, beside the commit the session made.

1. **How does hera's nginx serve a vhost chosen by name on port 443, and does it do so today?** The routes of `johnw.omlxProxy` are servers on ports of their own, under hera's certificate for `hera.lan`. This request needs a server chosen by its name, on port 443, with a certificate of its own. The answer says whether the module offers that or is changed to; whether hera's nginx, as it runs today, can listen on port 443; on which of hera's addresses it listens, the LAN's and WireGuard's both being needed; and what answers a request on that port under another name, which this server should not.
2. **Where do the certificate and the key go, and under what names?** The two paths, `<cert_file>` and `<key_file>`, with the owner and mode that let hera's nginx read them. And whether hera has a renewal list for the name to join: by the staging request's account, hera's certificate for `hera.lan` was issued by hand and is in no renewal list.
3. **Which sources does the vhost admit?** The default is the same sources that hera's other LAN-facing names admit. What must be among them: John's Macs on the LAN, his phone over WireGuard, and hera itself, since John runs the checks of section 8 on hera and may pair a browser there. The answer states them as the module names them, and John confirms them before the switch.
4. **Does hera's nginx add anything to every vhost?** A response header above all, and also a log, a rate limit, a rewrite or an error page. Each is named in the answer. None may reach this vhost's responses.
5. **What is `<HA_addr>`?** Home Assistant runs on Vulcan. The answer says whether this session holds the address from which Vulcan reaches hera's nginx, as its host registry held the address the staging route admitted; whether, as far as this session can tell, Home Assistant's calls come from that address; and how John may read the address at hera, given that the vhost logs nothing. John confirms the value and writes it into `gateway.toml` himself.

## 7. John's acts, and their order

1. **The certificate**, for `inbox.hera.lan`, issued by his own root CA, which his devices already trust. Issuing it is his act and never an assistant's. He puts the two files at `<cert_file>` and `<key_file>`, so this session's answer to question 2 comes first. It is done before the switch, since nginx does not load a vhost whose certificate file is absent.
2. **The DNS record** `inbox.hera.lan`, pointing at hera, in Technitium. The address is his to choose: one of hera's that his devices reach on the LAN and over WireGuard, and one that the vhost listens on.
3. **His word, and the switch of hera.** He confirms `<sources>` first. The vhost may be switched in before the packaged gateway runs: it answers 502 until then.
4. **`gateway.toml`**, on hera, by his own hand: `origin = "https://inbox.hera.lan"`; `forwarders = []`, the empty list written on purpose, since no proxy stands before hera's nginx; `port = 7443`, or the line left out, 7443 being that key's default; and later `ha_host = "<HA_addr>"`.
5. **Home Assistant.** Its two addresses become `https://inbox.hera.lan/v1/ha/answer` and `https://inbox.hera.lan/v1/ha/report`, in its own configuration, which is his to change. Home Assistant's host must trust his root to call the name; it already calls names under his CA.

## 8. How it is checked after the switch

Checks 1, 2 and 4 need the packaged gateway running on hera; until then each prints nginx's 502, which shows the name, the certificate and the vhost and nothing more. Check 3 needs no gateway.

1. `curl -s -D - -o /dev/null https://inbox.hera.lan/pair`, from a machine that trusts the root and is among `<sources>`, shows status 200, the gateway's `Content-Security-Policy` header and `Strict-Transport-Security: max-age=31536000`. It is a GET that prints the response's headers: the pages take GET alone, so a HEAD, as `curl -I` sends, is answered 401. Beside nginx's usual `Server` and `Date`, any header that hera's nginx adds is reported back, by its name.
2. `curl -s https://inbox.hera.lan/v1/sync` prints a JSON refusal whose `code` is `signature_missing`.
3. From a machine that is not Home Assistant's, `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://inbox.hera.lan/v1/ha/answer` prints 403, whether the gateway runs or not. Where `<HA_addr>` is an address of Vulcan's, the check is not run on Vulcan: from there the call passes the `allow` line and reaches the gateway.
4. On hera, `curl -s https://inbox.hera.lan/build.json | cmp - ~/.local/share/agent-inbox-web/build.json && echo same` prints `same`: the file served equals the bundle's own.
5. From a source that is not among `<sources>`, where there is one to try, the request of check 2 is refused by the vhost itself, with nginx's 403.
6. The vhost wrote no access log line and no error log line for any of these.
7. On hera, while the gateway runs, `curl -s -H 'Host: inbox.hera.lan' http://127.0.0.1:7443/pair` prints a JSON refusal whose `code` is `not_found`. That is the gateway's rule for `Host`, and the reason the vhost sends the loopback authority. The request is refused before anything is counted or logged, so the check leaves no trace in the gateway. No other request is sent to the loopback port by hand: one that carries the right `Host` and no `X-Forwarded-For` is recorded by a production gateway as a request that did not come through the proxy.

That Home Assistant's own calls pass is not probed by hand: a call without the right secret counts toward the breaker. It is seen at John's first real use, by a tap on a real notification's button.

## 9. The staging name

**No longer asked.** John decided on 2026-11-23 (J55) that his own device rows are run on production alone, `https://inbox.hera.lan`, as part of first real use: the staging name `inbox-dev.hera.lan` is not stood up, no certificate, DNS record or vhost is asked of him or of this session for it, and no request for a staging vhost is drafted or sent. Nothing of this section is to be answered. The rows themselves are in `web/README.md`, "John's rows". What follows is kept as it was written on 2026-11-18, as the record of what a staging vhost would be should John ask for one later.

Not needed for John's first use. It may be answered with this request or after it.

By the same decision the staging name becomes `inbox-dev.hera.lan`: a second vhost of the same shape on hera's nginx, in front of the development gateway, which is run by hand from a checkout and listens with plain HTTP on hera's loopback, port 7444. It takes the place of the staging route asked on 2026-11-16 (`docs/requests/2026-11-16-staging-route-hera.md`) and of Vulcan's staging vhost. What differs from the block of section 3:

- `server_name inbox-dev.hera.lan`, with a certificate and key of its own, which John issues as he does production's.
- The upstream is `http://127.0.0.1:7444`, and `Host` is `127.0.0.1:7444`.
- The location `/v1/ha/` holds `deny all` alone and no proxy line. The development fleet's fake Home Assistant, a stand-in that runs beside the development gateway, calls that gateway on hera itself and never through the name.
- It answers 502 whenever the development gateway is not running, as expected.

Every other line, and every row of section 5 but the one on `<HA_addr>`, holds for it. Whether the staging route on hera, where it is switched in, is taken out with this change is this session's to say and John's to decide. The DNS record `inbox-dev.hera.lan` and the certificate are John's acts, as production's are.

## 10. What is not asked

- Anything on Vulcan. The request for a vhost there (`docs/requests/2026-11-17-production-vhost-vulcan.md`) is withdrawn.
- A listener on port 80 for the name. Where the module gives every name one, it does nothing but redirect to `https://inbox.hera.lan` and never proxies.
- The certificate itself and the DNS record, which are John's acts.
- The gateway's package and its launchd agent, which are the packaging brief's.
- Anything of Home Assistant's configuration: its package and its secrets are John's to paste.
- `gateway.toml`, which John writes by hand.
