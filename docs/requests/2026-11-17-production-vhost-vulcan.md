# Request: a vhost on Vulcan for the agent inbox's production name

**Withdrawn on 2026-11-18**, by John's decision of that day: the agent inbox is served from hera under a name of hera's own, `https://inbox.hera.lan`, a virtual host on hera's nginx, so no vhost on Vulcan stands before it and nothing is asked of Vulcan's repository for the inbox. Everything below this line is left as it was written, as the record.

To the session that owns Vulcan's NixOS repository. From the coordinator of the agent inbox's web app, the session that sends this file and takes its answer. Written on 2026-11-17. The file stands by itself: nothing else of the agent inbox's repository is needed to act on it. Paths are from the root of Vulcan's repository.

Placeholders, each written once here and used below as it stands:

| Placeholder | Stands for | Who fills it | Value |
|---|---|---|---|
| `<P_route>` | the port of hera's route for this name | the session that owns the Macs' configuration chooses it; the coordinator passes it on | chosen on 2026-11-17: `8447`, written out in the block of section 3 |
| `<HA_addr>` | the address from which Home Assistant's calls reach Vulcan's nginx, as `$remote_addr` reads it | this session determines it and reports it back | not reported yet |

## 1. What is asked

A vhost `inbox.vulcan.lan` on Vulcan's nginx, beside the staging vhost `inbox-dev.vulcan.lan` and after its pattern, with its place in the renewal list, a blackbox target and the ports line. One location differs from staging's: `/v1/ha/` is open to Home Assistant's address alone. The certificate and the DNS record are John's acts. Nothing is switched but by John.

## 2. Background

- The agent inbox gateway is a service of John's on hera: an HTTP server, and the web page it serves.
- In production it is a packaged service on hera that listens with plain HTTP on hera's loopback and on no other address.
- John's browsers reach it as `https://inbox.vulcan.lan`, the production name: the vhost asked here, which proxies to `https://hera.lan:8447` (the port is `<P_route>`), verified against the Vulcan CA with `Host: hera.lan`, as `hera-llm-proxy` and the staging vhost do.
- hera's nginx proxies that port to the gateway's loopback port (the other request, to the session that owns the Macs' configuration, which also chose the port).
- Home Assistant, which runs on Vulcan, calls two paths of this name, `POST /v1/ha/answer` and `POST /v1/ha/report`, from its `rest_command`s. They are how a tap on a notification's button reaches the gateway.
- Every API request is signed over its raw path and raw query, and the page's stream is one long response.
- The page holds a key that answers as John. Whoever can serve a page under this name can make his browsers sign. So the vhost adds nothing to a response and logs nothing of a request.

## 3. The vhost

The whole block, flush left as staging's is:

```nix
services.nginx.virtualHosts."inbox.${hostPolicy.dnsName}" = {
  forceSSL = true;
  http2 = true;
  sslCertificate = "/var/lib/nginx-certs/inbox.${hostPolicy.dnsName}.crt";
  sslCertificateKey = "/var/lib/nginx-certs/inbox.${hostPolicy.dnsName}.key";
  extraConfig = ''
    access_log off;
  '';
  locations."/" = {
    proxyPass = "https://hera.lan:8447";        # no URI part: the request target passes byte for byte
    recommendedProxySettings = false;           # else Host becomes the client-facing name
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
    proxyPass = "https://hera.lan:8447";
    recommendedProxySettings = false;
    extraConfig = ''
      allow <HA_addr>;
      deny all;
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
};
```

`<P_route>`, the port of hera's route, is 8447, the same in both locations. The coordinator has passed it on by writing it into both `proxyPass` lines, so the one placeholder left in the block is `<HA_addr>`.

Why each setting that differs from an ordinary vhost is as it is. The first eight are staging's reasons, unchanged:

- `http2 = true`: each open tab holds one long stream, and HTTP/1.1 allows a browser about six connections to an origin. It is left out if nginx has it globally.
- `access_log off`: a request path names item and session ids and a search's words, and the gateway itself keeps no access log for that reason.
- `proxyPass` with no URI part: every API request is signed over its raw path and raw query, so the request target must pass byte for byte.
- `recommendedProxySettings = false`: the recommended settings send `Host $host` and the `X-Forwarded-*` headers, and the upstream has a TLS name of its own, as in `hera-llm-proxy.nix`.
- The `proxy_ssl_*` lines and `Host hera.lan`: the upstream is verified against the Vulcan CA under the name `hera.lan`. hera's own nginx then sets the `Host` that the gateway asks for; this vhost does not.
- `X-Forwarded-For $remote_addr` replaces whatever the client sent, and is the one statement of who the client is that the gateway trusts. hera's nginx appends Vulcan's own address after it, and the gateway reads the header from its end.
- `proxy_http_version 1.1` with an empty `Connection`, `proxy_buffering off`, `proxy_cache off`, `gzip off` and the two timeouts of 3600 s: the page's stream is one long response whose every frame must pass at once, and the gateway writes a comment line on it every 15 s.
- No `add_header` anywhere, since the gateway sets the page's security policy itself and a test reads it.

What production's `/v1/ha/` location adds:

- **The `allow` line before `deny all`.** On staging this location is `deny all` alone. In production Home Assistant's two calls must pass, and no other caller's may: three calls of `/v1/ha/answer` with a wrong secret pause every answer of John's until he resets a breaker at hera's terminal, so any device of the LAN that could reach the path could stop his answers.
- **`<HA_addr>` is this session's to determine**, since Home Assistant is served from Vulcan itself: it is what nginx's `$remote_addr` reads when Home Assistant's `rest_command` calls `https://inbox.vulcan.lan/v1/ha/answer`. It is reported back with the answer to this request, because hera's `gateway.toml` must name the same address as `ha_host`: the gateway compares the forwarded address with that key and refuses any other. The key takes one unicast IPv4 address, a loopback address among them, so an IPv6 `$remote_addr` would need the call made over IPv4.
- **Every proxy line of the location `/` is written out again.** nginx inherits no `proxy_pass` into a location, and a location that sets one `proxy_set_header` inherits none of its parent's.
- **`X-Forwarded-For $remote_addr` on this location too**: it is the address the gateway compares with `ha_host`.

## 4. With it

- The name in the `DOMAINS` array of `certs/renew-nginx-certs.sh`.
- The module's import in `hosts/vulcan/application-modules.nix`, if the vhost is a module of its own and not a second block of the staging module.
- A blackbox HTTPS target on `https://inbox.vulcan.lan/pair` that expects 200. It reads down, with a 502, until John's switch-over starts the packaged gateway on hera, so when the target goes in is this session's and John's to settle. The probe must be a GET: the gateway's pages take GET alone and answer a HEAD 401.
- A line in `docs/ports.txt`.

## 5. What the vhost must preserve

- [ ] The request target passes byte for byte.
- [ ] The three signature headers, `Content-Digest`, `Signature-Input` and `Signature`, and the body pass untouched.
- [ ] The stream is neither buffered nor cut.
- [ ] The client's address is set in `X-Forwarded-For`, not appended to what the client sent.
- [ ] No access log of this vhost. A stated residue: nginx's error log still names the request line of a failed upstream call.
- [ ] No `add_header`.
- [ ] HTTP/2 to the browser.
- [ ] `/v1/ha/` is open to Home Assistant's address alone, and is proxied with the same lines as every other path.

## 6. John's acts, and their order

1. The certificate first: `sudo /etc/nixos/certs/renew-certificate.sh "inbox.vulcan.lan" -o /var/lib/nginx-certs -d 365 --owner nginx:nginx`. It is never an assistant's to run, and it must be done before the switch, since nginx does not load a vhost whose certificate file is absent.
2. The DNS record in Technitium, unless a wildcard already answers.
3. His word, and the switch.
4. That Home Assistant's host trusts the root for its `rest_command`s, in the bundle that `REQUESTS_CA_BUNDLE` names in Home Assistant's environment. If this session knows that it does not, it says so in its answer. John's devices trust the root already, for staging.

## 7. How it is checked after the switch

Checks 1 and 2 need the packaged gateway running on hera; until then each prints nginx's 502, which shows the vhost and the upstream's TLS and nothing more. Check 3 needs neither.

1. `curl -s -D - -o /dev/null https://inbox.vulcan.lan/pair` from a machine that trusts the root shows status 200, the gateway's `Content-Security-Policy` header and `Strict-Transport-Security: max-age=31536000`. It is a GET that prints the response's headers: a HEAD, as `curl -I` sends, is answered 401. Beside nginx's usual `Server` and `Date`, any header that Vulcan's nginx adds to every vhost is to be reported back, by its name.
2. `curl -s https://inbox.vulcan.lan/v1/sync` prints a JSON refusal whose `code` is `signature_missing`.
3. From a machine that is not Home Assistant's, `curl -s -o /dev/null -w '%{http_code}' -X POST https://inbox.vulcan.lan/v1/ha/answer` prints 403, whether the gateway runs or not. Where `<HA_addr>` is an address of Vulcan's own, the check is not run on Vulcan: from there the call passes the `allow` line and reaches the gateway.

That Home Assistant's own calls pass is not probed by hand: a call without the right secret counts toward the breaker. It is seen at John's first real use, by a tap on a real notification's button.

## 8. What is not asked

- Anything of the staging vhost `inbox-dev.vulcan.lan`, which stands.
- Anything on hera.
- Anything of Home Assistant's configuration: its package and its secrets are John's to paste.
