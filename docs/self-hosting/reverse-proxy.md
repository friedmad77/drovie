# Reverse proxy and HTTPS

Drovie listens on plain HTTP on port 3001. Put a reverse proxy in front of it
for HTTPS and a domain name. Any proxy works, as long as it gets two things
right:

1. **Live updates (SSE).** `/api/sse/events` is a long-lived Server-Sent Events
   stream that drives live request progress in the web app and the Drovie
   for Plex apps. The proxy must not buffer it, must not cache it, and must allow
   connections that stay open for an hour or more. If live progress never
   updates, or drops every 60–100 seconds, this is why.
2. **Forwarded headers.** Send `X-Forwarded-For` and `X-Forwarded-Proto`.
   Then set `TRUST_PROXY=1` in `.env`, so Drovie reads the client address
   from the header that one proxy hop sets. Drovie ignores `X-Forwarded-For`
   until you do, because without a proxy in front any client could set it and
   choose its own rate-limit bucket. With two proxies in a row (say a
   Cloudflare Tunnel into nginx), use `TRUST_PROXY=2`.

Browsers cannot set headers on an EventSource, so the web app opens the SSE
stream with a one-time ticket that expires in a minute. Older Drovie for Plex
builds still put the login token itself in the URL (`?token=...`), so turn off
access logging for `/api/sse/events` to keep tokens out of proxy logs. The
examples below do.

After the proxy is up, set the public address (**Settings → Email notifications**, the app URL field) to the HTTPS URL,
so links in emails and push notifications point at it.

## Caddy

Caddy gets certificates automatically and streams SSE without extra settings.

```caddyfile
requests.example.com {
	log {
		output discard  # or keep logs and filter /api/sse/events out
	}
	reverse_proxy drovie:3001 {
		flush_interval -1
	}
}
```

If Caddy is not on the same Docker network as Drovie, use `127.0.0.1:3001` (or
the host's address) instead of `drovie:3001`.

## nginx

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name requests.example.com;
    # ssl_certificate / ssl_certificate_key ...

    location /api/sse/events {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
        proxy_send_timeout 1h;
        access_log off;   # the URL carries the login token
    }

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 10m;
    }
}
```

## Traefik

Labels for the `app` service in `docker-compose.yml` (Traefik v3, with an
`websecure` entrypoint and a `letsencrypt` resolver already configured):

```yaml
    labels:
      - traefik.enable=true
      - traefik.http.routers.drovie.rule=Host(`requests.example.com`)
      - traefik.http.routers.drovie.entrypoints=websecure
      - traefik.http.routers.drovie.tls.certresolver=letsencrypt
      - traefik.http.services.drovie.loadbalancer.server.port=3001
```

Traefik streams SSE unbuffered by default. If you set `respondingTimeouts` on
the entrypoint, keep `readTimeout` at 0 or above an hour. Drop the `ports:`
mapping from the `app` service if only Traefik should reach it.

## Cloudflare (proxied DNS or Tunnel)

Cloudflare in front of Drovie needs two settings, or live updates break:

1. **Turn off HTTP/3 (QUIC)**: Speed → Optimization → Protocol Optimization.
   Long-lived SSE connections are unstable over QUIC; HTTP/2 is fine.
2. **Bypass the cache for the SSE route**: Caching → Cache Rules → create a
   rule where *URI Path* equals `/api/sse/events` (with your sub-path in front,
   if you use one), action *Bypass cache*.

Cloudflare closes idle proxied connections after 100 seconds. Drovie sends a
keep-alive on the stream well within that, so no extra setting is needed.

With Cloudflare Tunnel, point the public hostname at `http://drovie:3001` (or
`http://<host>:3001`).

## Serving under a sub-path

For `https://example.com/drovie/`, set `BASE_PATH=/drovie` (see
[Running under a sub-path](README.md#running-under-a-sub-path)),
then forward **two** paths to Drovie:

- `/drovie/` (the web app; Drovie also accepts `/drovie/api/...`)
- `/api/` at the root of the host, because the web app calls the API at
  `/api/...` on the same origin

nginx example:

```nginx
location /drovie/ { proxy_pass http://127.0.0.1:3001; }        # no trailing path: keep /drovie/
location /api/    { proxy_pass http://127.0.0.1:3001; }
location /api/sse/events { proxy_pass http://127.0.0.1:3001; proxy_buffering off; proxy_read_timeout 1h; access_log off; }
```

Drovie redirects `/drovie` to `/drovie/` itself. Don't strip the prefix in the
proxy: Drovie expects to see it.
