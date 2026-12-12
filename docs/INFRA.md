# Reference Infrastructure Topology (`docs/INFRA.md`)

> **Target Environment:** Linux VPS production stack (Docker Compose + TLS Reverse Proxy)  
> **Confidentiality Policy:** Reference architecture using generic RFC 2606 placeholders — zero real IPs, hostnames, or credentials.

---

## 1. Recommended Server Specification

| Role | Example Hostname | OS & Sizing | Runtime Stack | Public Network Exposure |
| :--- | :--- | :--- | :--- | :--- |
| **Application Host** | `your-vps.example.com` (`<YOUR_VPS_IP>`) | Ubuntu `22.04/24.04 LTS` or Debian `12`, `4–8 GB RAM`, `20+ GB` disk | Docker Engine `24+`, Compose v2, host Nginx / Caddy / Traefik / CloudPanel | Public TCP **80 / 443** only via host reverse proxy |

> On shared servers alongside mail servers (e.g., Mailcow) or other websites, keep all existing host ports untouched and bind the gateway's internal Nginx container exclusively to `127.0.0.1:${PROXY_BIND_PORT:-3000}`.

---

## 2. Docker Networks & Services (`san-whatsapp-gateway`)

Production runs [`infra/docker-compose.yml`](../infra/docker-compose.yml) under fixed project name `san-whatsapp-gateway` so named volumes persist across releases.

| Service | Image Source | Compose Profile | Networks | Memory Limit | Responsibility |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `postgres` | `postgres:16-alpine` | `bundled-postgres` | `internal` | `512m` | ACID persistence (`pg_data`), never exposed externally |
| `redis` | `redis:7-alpine` | `bundled-redis` | `internal` | `256m` | BullMQ queues, QR locks, idempotency Lua, `noeviction` AOF (`redis_data`) |
| `waha` | `devlikeapro/waha:gows` | *(always active)* | `internal`, `edge` | `1280m` | Go WhatsApp WebSocket sidecar (`waha_sessions`), healthcheck `/ping` |
| `api` | `ghcr.io/<owner>/san-wa-api` *(or `build.yml`)* | *(always active)* | `internal`, `edge` | `384m` | Fastify v5 Control Plane HTTP/SSE (`3333`), `/health` |
| `worker` | `ghcr.io/<owner>/san-wa-api` *(or `build.yml`)* | *(always active)* | `internal`, `edge` | `384m` | Outbound BullMQ FIFO workers (`concurrency: 1`/session) + HMAC outbox |
| `dashboard` | `ghcr.io/<owner>/san-wa-dashboard` *(or `build.yml`)* | *(always active)* | `internal`, `edge` | `384m` | Next.js 15 App Router UI + isolated `/pair` route (`3000`) |
| `proxy` | `nginx:1.27-alpine` | *(always active)* | `edge` | `128m` | Internal router on `127.0.0.1:3000`: `/api/` -> `api`, `/internal/` -> `403`, `/` -> `dashboard` |

- **Bundled vs External Profile Isolation:** Setting `COMPOSE_PROFILES=""` cleanly omits `postgres` and `redis` containers; `api` and `worker` execute startup readiness retries (`waitForBackingServices`) and read `DATABASE_URL` / `REDIS_URL` from `shared/.env`.
- **Portable Prebuilt Images:** `dashboard` is built with `NEXT_PUBLIC_API_URL=""` (same-origin relative `/api/v1/*` routing), so one immutable multi-arch GHCR image serves any custom domain without rebuilding. Adding [`infra/docker-compose.build.yml`](../infra/docker-compose.build.yml) overrides `image:` with local source builds (`--build-local`).

---

## 3. Host Reverse Proxy & Security Boundary

- Reference templates live in [`infra/proxy-templates/`](../infra/proxy-templates/) (`nginx-standalone.conf`, `cloudpanel-vhost-snippet.conf`, `Caddyfile`, `traefik-dynamic.yml`) and [`infra/vps/nginx-site.conf.template`](../infra/vps/nginx-site.conf.template).
- Host reverse proxy terminates TLS and forwards traffic to `http://127.0.0.1:${PROXY_BIND_PORT:-3000}`:
  - `/internal/*` -> `return 403;` (internal WAHA webhooks stay restricted to Docker bridge subnets).
  - `/api/v1/pairing/stream` and `/api/v1/events/stream` -> `proxy_buffering off;`, `proxy_cache off;`, `proxy_read_timeout 3600s;`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`.
  - `/pair` and `/api/v1/pairing/*` -> `Referrer-Policy: no-referrer`, `Cache-Control: no-store`.

---

## 4. Release Tree, Configuration & Privilege Separation

`<APP_DIR>` defaults to `/opt/san-wa` (standalone installs) or `/home/<vhost-user>/htdocs/<domain>` (`--vhost-user`), stored in `/etc/san-wa/san-wa.conf`.

```text
<APP_DIR>/
├── current -> <APP_DIR>/releases/<RELEASE_ID>
├── releases/
│   └── <RELEASE_ID>/             # Immutable source/release snapshots (last 5 kept)
├── shared/
│   └── .env                      # Persistent production secrets (chmod 600)
└── backups/
    └── postgres/                 # pg_dump -Fc archives + .sha256 checksums (7d retention)
```

| Host Artifact | Repository Source | Installed Destination & Mode | Purpose |
| :--- | :--- | :--- | :--- |
| Unified CLI | [`infra/vps/san-wa`](../infra/vps/san-wa) | `/usr/local/sbin/san-wa` (`root:root 0750`) + `san-wa-deploy` symlink | Production lifecycle, backup, restore, doctor, vhost mount |
| CLI Config | [`san-wa.conf.example`](../san-wa.conf.example) | `/etc/san-wa/san-wa.conf` (`root:root 0640`) + `gateway.conf` symlink | Active `APP_DIR`, `DOMAIN`, proxy/DB/Redis/build modes |
| Service Unit | [`infra/vps/san-wa.service`](../infra/vps/san-wa.service) | `/etc/systemd/system/san-wa.service` | Starts active release automatically on server boot |
| Daily Backup Cron | [`infra/vps/san-wa-backup.cron`](../infra/vps/san-wa-backup.cron) | `/etc/cron.d/san-wa-backup` | Runs `san-wa backup` daily at `03:15 UTC` |
| Sudoers Policy | Rendered by installer | `/etc/sudoers.d/san-wa` (`0440`) | Grants deploy user passwordless execution of `san-wa` only |
| Standalone Nginx Vhost | [`infra/vps/nginx-site.conf.template`](../infra/vps/nginx-site.conf.template) | `/etc/nginx/sites-available/<domain>.conf` | Optional HTTPS Nginx reverse proxy |

---

## 5. Backup & Verification Policy

- Daily cron executes `/usr/local/sbin/san-wa backup`: creates compressed `pg_dump -Fc` archive + `.sha256` file (`chmod 600`), pruning backups older than `SAN_WA_BACKUP_RETENTION_DAYS` (`7` days default).
- Both bundled PostgreSQL containers and external `DATABASE_URL` servers are backed up and restored uniformly (`san-wa backup` / `san-wa restore`). See [docs/RUNBOOKS.md](./RUNBOOKS.md) (Runbook #02) for ephemeral container verification steps.
