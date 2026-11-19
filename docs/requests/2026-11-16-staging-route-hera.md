# Request: a route on hera for the agent inbox's staging name

**Superseded on 2026-11-18** by section 9 of `docs/requests/2026-11-18-production-vhost-hera.md`. By John's decision of that day the staging name becomes `inbox-dev.hera.lan`, a virtual host on hera's nginx in front of the development gateway, and no longer a route reached through Vulcan. Whether the route asked below, where it is switched in, is taken out is the nix-config session's to say and John's to decide. Everything below this line is left as it was written, as the record.

To the session that owns nix-config, the Macs' configuration. From the coordinator of the agent inbox's web app, the session that sends this file and takes its answer. Written on 2026-11-16. The file stands by itself: nothing else of the agent inbox's repository is needed to act on it.

## 1. What is asked

One route of the module `johnw.omlxProxy` on hera for the staging name of the agent inbox, and two changes to that module, which it does not yet offer for a route. Nothing is switched but by John.

## 2. Background

- The agent inbox gateway is a service of John's on hera: an HTTP server, and the web page it serves.
- Its development gateway, the copy used while the page is built, is run by hand while a build session, an AI session that builds the page, works (`agent-inbox --env dev serve`) and listens with plain HTTP on hera's loopback, port 7444.
- John's browsers reach it as `https://inbox-dev.vulcan.lan`, the staging name: a vhost on Vulcan (the other request, to the session that owns Vulcan's repository) that proxies to `https://hera.lan:<P_route_dev>`, verified against the Vulcan CA with `Host: hera.lan`, as Vulcan's `hera-llm-proxy` does.
- hera's nginx proxies that port to loopback 7444; that hop is the route asked here.
- Every API request is signed over its raw path and raw query, and the page's stream is one long response.

## 3. The route

```nix
johnw.omlxProxy.routes = [
  { path = "/inbox-dev"; port = 7444; origin = <P_route_dev>; }
];
```

`<P_route_dev>` is this session's to choose: a port free on hera's listen addresses and distinct from every route's `port` and `origin`. The route has no `rewritePaths`. The port chosen is reported back with the answer to this request, since the Vulcan vhost needs it.

## 4. Two changes to the module

The paths are nix-config's, written from the directory that holds its checkout, so `nix/config/launchd.nix` is `config/launchd.nix` in the repository. The line numbers are those of a reading made on 2026-11-16; where the code has moved, the code is followed.

(a) **This route's origin server admits Vulcan's address alone and denies every other.** Today every route's server takes the module's whole `allowedSources` (`nix/config/launchd.nix:105-107`, where the list is made, and `:223-224`, where each route's server writes it before `deny all`). hera's list holds more peers than Vulcan. The Vulcan vhost refuses one path of the gateway, `/v1/ha/`, to every address and writes no access log; a peer that reaches the route directly is held to neither rule.

(b) **This route's server writes no access log.** Today each route's server writes one (`launchd.nix:221`). A request path names item and session ids and a search's words, and the gateway itself keeps no access log for that reason.

The option names are this session's to choose. A per-route `allowedSources` and a per-route switch for the log are suggested.

## 5. What the route must preserve

- [ ] The request target passes byte for byte: a server on a port of its own and `proxy_pass` with no URI part, which is what a route with `origin` gets; never the path prefix, which rewrites.
- [ ] The headers `Content-Digest`, `Signature-Input` and `Signature` and the body pass untouched.
- [ ] `proxy_buffering off`, and no read or send timeout under 3600 s (the gateway writes a comment line every 15 s).
- [ ] `X-Forwarded-For $proxy_add_x_forwarded_for` is kept as the module has it (`launchd.nix:234`), since the gateway reads the client's address from the end of that header, and Vulcan's address as hera sees it must be its last entry.
- [ ] No `add_header`: the gateway sets every response header.
- [ ] Plain HTTP to loopback 7444, which answers 502 whenever the development gateway is not running, as expected.

## 6. What is not asked

- The production route. It is a later request, `{ path = "/inbox"; port = <P_gw>; origin = <P_route>; }`, with two ports not yet chosen.
- A certificate. hera's certificate for `hera.lan` serves the route. As a fact for this session: that certificate was issued by hand, is in no renewal list, and ends on 2027-08-21.
- Anything on Vulcan.

## 7. What John must switch

John reviews the change and switches hera himself. Then he gives the coordinator the port chosen, and Vulcan's address as hera sees it goes into the development gateway's `forwarders`, the key of its configuration that names the proxy whose forwarded header it trusts. No address is written in this file.

## 8. How it is checked after the switch

1. From Vulcan, `curl -s https://hera.lan:<P_route_dev>/v1/sync` prints a JSON refusal whose `code` is `signature_missing` while the development gateway runs, and nginx's 502 otherwise.
2. From any other peer of hera's list of allowed sources, the same request is refused by the route's server itself, whether or not the development gateway runs.
3. The route's server wrote no access log line for either.
