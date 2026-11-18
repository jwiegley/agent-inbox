# Request: a route on hera for the agent inbox's production name

**Superseded on 2026-11-18** by `docs/requests/2026-11-18-production-vhost-hera.md`. John decided that day that the agent inbox is served from hera under a name of hera's own, `https://inbox.hera.lan`, a virtual host on hera's nginx, with no vhost on Vulcan before it. The route asked below is no longer asked, and its port, 8447, is no longer used. Everything below this line is left as it was written, as the record.

To the session that owns nix-config, the Macs' configuration. From the coordinator of the agent inbox's web app, the session that sends this file and takes its answer. Written on 2026-11-17. The file stands by itself: nothing else of the agent inbox's repository is needed to act on it.

Answered on 2026-11-17: the session chose both ports and reported them back. They stand in the table's last column, and the text below keeps the placeholders' names.

Placeholders, each written once here and used below as it stands:

| Placeholder | Stands for | Who fills it | Value |
|---|---|---|---|
| `<P_gw>` | the loopback port of the packaged gateway on hera | this session chooses it and reports it back | chosen on 2026-11-17: `7443`, the gateway's own default |
| `<P_route>` | the port of the route's own server on hera's listen addresses | this session chooses it and reports it back | chosen on 2026-11-17: `8447`; 8443 was taken already |
| `<Vulcan_addr>` | Vulcan's address as hera sees it, the peer address of Vulcan's nginx | this session already holds it: it is the address the staging route admits | never written here |

## 1. What is asked

One more route of the module `johnw.omlxProxy` on hera, for the production name of the agent inbox, with the two settings the staging route was given: its server admits Vulcan's address alone, and it logs nothing of a request. Nothing is switched but by John.

## 2. Background

- The agent inbox gateway is a service of John's on hera: an HTTP server, and the web page it serves.
- In production it is a packaged service, a launchd agent that this same session packages from the brief `docs/packaging-nix.md` of the agent inbox's repository (a request of its own). It listens with plain HTTP on hera's loopback, port `<P_gw>`, and on no other address.
- John's browsers reach it as `https://inbox.vulcan.lan`, the production name: a vhost on Vulcan (the other request, to the session that owns Vulcan's repository) that proxies to `https://hera.lan:<P_route>`, verified against the Vulcan CA with `Host: hera.lan`, as Vulcan's `hera-llm-proxy` does.
- hera's nginx proxies that port to loopback `<P_gw>`; that hop is the route asked here.
- Home Assistant, which runs on Vulcan, calls two paths of the same name, `/v1/ha/answer` and `/v1/ha/report`, and they come by the same two hops.
- Every API request is signed over its raw path and raw query, and the page's stream is one long response.
- The gateway serves a request only under the `Host` of its own loopback listener, and takes the client's address from the end of `X-Forwarded-For`. Section 5 says what each rule asks of the route.

## 3. The route

Beside the staging route, which stands as it is:

```nix
johnw.omlxProxy.routes = [
  {
    path = "/inbox";
    port = <P_gw>;
    origin = <P_route>;
    allowedSources = [ "<Vulcan_addr>/32" ];
    logRequests = false;
  }
];
```

- `<P_gw>` is this session's to choose: a port free on hera's loopback, and none of 7444, 7445 and 7446, which the development gateway and its two stand-ins use. 7443 is the gateway's own default and may stand. The packaged gateway's `gateway.toml` takes the same number as its `port`, so the number chosen here is the number written there.
- `<P_route>` is this session's to choose: a port free on hera's listen addresses and distinct from every route's `port` and `origin`, the staging route's among them.
- `<Vulcan_addr>` is written as the staging route writes it, from the host registry, so that no address is spelt in the file.
- The route has no `rewritePaths`.

Both ports are reported back with the answer to this request: the Vulcan vhost needs `<P_route>`, and the gateway's package needs `<P_gw>`. They were, on 2026-11-17: `port = 7443` and `origin = 8447` in the route above.

## 4. The route's two settings

Both are options the module already offers for a route with an origin, and the staging route sets both. They are asked of this route for the same reasons.

(a) **`allowedSources` names Vulcan's address alone.** The route's server then admits that one peer and denies every other, the module's own list of allowed sources included. The Vulcan vhost opens one path of the gateway, `/v1/ha/`, to Home Assistant's address alone and writes no access log; a peer that reached the route directly would be held to neither rule.

(b) **`logRequests = false`.** The route's server then writes no access log and discards its error log. A request path names item and session ids, a search of the history carries John's words in its query, and nginx ends an error-log line with the request line. The gateway itself keeps no access log for that reason.

## 5. What the route must preserve

Each row is what a route with `origin` gets from the module today. The rows are listed so that a later change to the module is held to them.

- [ ] The request target passes byte for byte: a server on a port of its own and `proxy_pass` with no URI part; never the path prefix, which rewrites.
- [ ] The headers `Content-Digest`, `Signature-Input` and `Signature` and the body pass untouched.
- [ ] `proxy_buffering off`, and no read or send timeout under 3600 s (the gateway writes a comment line on the stream every 15 s).
- [ ] `X-Forwarded-For $proxy_add_x_forwarded_for` is kept, since the gateway reads the client's address from the end of that header, and `<Vulcan_addr>` must be its last entry.
- [ ] `Host` is set to `127.0.0.1:<P_gw>`, the gateway's own loopback authority, as the module sets it for every origin server. The gateway answers 404 to a request under any other `Host`, the page's own name included, before it reads anything else of the request. A route that passed the name on, or another port, would show as a 404 on every path of the name.
- [ ] No `add_header`: the gateway sets every response header. The module's `proxy_redirect` and `proxy_cookie_flags` lines may stay: the gateway sends no `Location` header and sets no cookie.
- [ ] Plain HTTP to loopback `<P_gw>`, which answers 502 while the gateway is not running, as expected.

## 6. What is not asked

- Anything of the staging route (`/inbox-dev`), which stands.
- A certificate. hera's certificate for `hera.lan` serves the route. As a fact for this session, repeated from the staging request: that certificate was issued by hand, is in no renewal list, and ends on 2027-08-21.
- Anything on Vulcan.
- The gateway's package and its launchd agent, which are the packaging brief's.

## 7. What John must switch

John reviews the change and switches hera himself. The route may be switched in before the packaged gateway runs: it answers 502 until then. After the switch:

1. `<P_route>` goes to the coordinator, for the Vulcan vhost. The coordinator has it, 8447, and the Vulcan request now carries it.
2. `<P_gw>` goes into the packaged gateway's `gateway.toml` as `port`, or is left out there, 7443 being that key's default, and `<Vulcan_addr>` into its `forwarders`, the key that names the proxy whose forwarded header the gateway trusts. Both are written on hera, by John or by this session's package as the packaging brief settles it.

No address is written in this file.

## 8. How it is checked after the switch

1. From Vulcan, `curl -s https://hera.lan:<P_route>/v1/sync` prints a JSON refusal whose `code` is `signature_missing` while the packaged gateway runs, and nginx's 502 otherwise.
2. From any other peer of hera's list of allowed sources, the same request is refused by the route's server itself, with nginx's 403, whether or not the gateway runs.
3. The route's server wrote no access log line and no error log line for either.
4. On hera, while the gateway runs, `curl -s -H 'Host: inbox.vulcan.lan' http://127.0.0.1:<P_gw>/pair` prints a JSON refusal whose `code` is `not_found`. That is the gateway's rule for `Host`, and the reason the route sends the loopback authority. The request is refused before anything is counted or logged, so the check leaves no trace in the gateway. No other request is to be sent to the loopback port by hand: one that carries the right `Host` and no `X-Forwarded-For` is recorded by a production gateway as a request that came by neither proxy.
