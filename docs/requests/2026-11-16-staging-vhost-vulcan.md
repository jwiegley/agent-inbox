# Request: a vhost on Vulcan for the agent inbox's staging name

**Withdrawn on 2026-11-18**, by John's decision of that day: the agent inbox is served from hera under names of hera's own, and the staging name becomes `inbox-dev.hera.lan`, a virtual host on hera's nginx, so nothing further is asked of Vulcan's repository for the inbox. Whether the vhost asked below, where it is switched in, is taken out is John's word. Everything below this line is left as it was written, as the record.

To the session that owns Vulcan's NixOS repository. From the coordinator of the agent inbox's web app, the session that sends this file and takes its answer. Written on 2026-11-16. The file stands by itself: nothing else of the agent inbox's repository is needed to act on it. Paths are from the root of Vulcan's repository.

## 1. What is asked

A vhost `inbox-dev.vulcan.lan` on Vulcan's nginx, in a module of its own after the pattern of `hera-llm-proxy.nix`, with its place in the renewal list, the module's import, a blackbox target and the ports line. The certificate and the DNS record are John's acts.

## 2. Background

- The agent inbox gateway is a service of John's on hera: an HTTP server, and the web page it serves.
- Its development gateway, the copy used while the page is built, is run by hand on hera while a build session, an AI session that builds the page, works (`agent-inbox --env dev serve`) and listens there with plain HTTP on loopback, port 7444.
- John's browsers reach it as `https://inbox-dev.vulcan.lan`, the staging name: the vhost asked here, which proxies to `https://hera.lan:<P_route_dev>`, verified against the Vulcan CA with `Host: hera.lan`, as `hera-llm-proxy` does.
- hera's nginx proxies that port to its loopback 7444 (the other request, to the session that owns the Macs' configuration, which also chooses the port).
- Every API request is signed over its raw path and raw query, and the page's stream is one long response.
- This is the first `*.vulcan.lan` vhost that fronts a service on another machine; `hera-llm-proxy`, the one proxy to another machine today, is a loopback vhost.

## 3. The vhost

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

`<P_route_dev>` is the port of hera's route. The session that owns the Macs' configuration chooses it and the coordinator passes it on; the placeholder stands until then.

Why each setting that differs from an ordinary vhost is as it is:

- `http2 = true`: each open tab holds one long stream, and HTTP/1.1 allows a browser about six connections to an origin. It is left out if nginx has it globally.
- `access_log off`: a request path names item and session ids and a search's words, and the gateway itself keeps no access log for that reason.
- `proxyPass` with no URI part: every API request is signed over its raw path and raw query, so the request target must pass byte for byte.
- `recommendedProxySettings = false`: the recommended settings send `Host $host` and the `X-Forwarded-*` headers, and the upstream has a TLS name of its own, as in `hera-llm-proxy.nix`.
- The `proxy_ssl_*` lines and `Host hera.lan`: the upstream is verified against the Vulcan CA under the name `hera.lan`, as `hera-llm-proxy` verifies it.
- `X-Forwarded-For $remote_addr` replaces whatever the client sent, and is the one statement of who the client is that the gateway trusts. hera's nginx appends Vulcan's own address after it, and the gateway reads the header from its end.
- `proxy_http_version 1.1` with an empty `Connection`, `proxy_buffering off`, `proxy_cache off`, `gzip off` and the two timeouts of 3600 s: the page's stream is one long response whose every frame must pass at once, and the gateway writes a comment line on it every 15 s.
- No `add_header` anywhere, since the gateway sets the page's security policy itself and a test reads it.
- `/v1/ha/`, the paths by which Home Assistant calls the gateway, is refused to every address on staging, since the development fleet's fake Home Assistant, a stand-in that runs beside the development gateway, calls the gateway on hera itself. The production vhost will allow Home Assistant's address alone there.

## 4. With it

- The name in the `DOMAINS` array of `certs/renew-nginx-certs.sh`.
- The module's import in `hosts/vulcan/application-modules.nix`.
- A blackbox HTTPS target that watches the certificate and nginx and takes a 502 from the upstream as up, since staging answers 502 whenever the build session's gateway is not running.
- A line in `docs/ports.txt`.

## 5. What the vhost must preserve

- [ ] The request target passes byte for byte.
- [ ] The three signature headers, `Content-Digest`, `Signature-Input` and `Signature`, and the body pass untouched.
- [ ] The stream is neither buffered nor cut.
- [ ] The client's address is set in `X-Forwarded-For`, not appended to what the client sent.
- [ ] No access log of this vhost. A stated residue: nginx's error log still names the request line of a failed upstream call.
- [ ] No `add_header`.
- [ ] HTTP/2 to the browser.

## 6. John's acts, and their order

1. The certificate first: `sudo /etc/nixos/certs/renew-certificate.sh "inbox-dev.vulcan.lan" -o /var/lib/nginx-certs -d 365 --owner nginx:nginx`. It is never an assistant's to run, and it must be done before the switch, since nginx does not load a vhost whose certificate file is absent.
2. The DNS record in Technitium, unless a wildcard already answers.
3. His word, and the switch.
4. That each device trusts the root, which the phone already does for `hass.vulcan.lan`.

## 7. How it is checked after the switch

1. `curl -s -D - -o /dev/null https://inbox-dev.vulcan.lan/pair` from a machine that trusts the root shows the gateway's `Content-Security-Policy` header, while the development gateway runs. It is a GET that prints the response's headers: the pages take GET alone, so a HEAD, as `curl -I` sends, is answered 401. Beside nginx's usual `Server` and `Date`, any header that Vulcan's nginx adds to every vhost is to be reported back, by its name, so that the page's policy can be checked against it.
2. `curl -s https://inbox-dev.vulcan.lan/v1/sync` prints a JSON refusal whose `code` is `signature_missing`, while it runs.
3. `curl -s -o /dev/null -w '%{http_code}' -X POST https://inbox-dev.vulcan.lan/v1/ha/answer` prints 403, whether it runs or not.

That the frames of the stream arrive one by one is not this request's to show: it is spike S2's, a trial the build session runs through the staging name once both hops are in.

## 8. What is not asked

- The production vhost `inbox.vulcan.lan`. It is a later request.
- Anything on hera.
