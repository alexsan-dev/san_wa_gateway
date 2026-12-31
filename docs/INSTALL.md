# Production Server Installation Guide (`docs/INSTALL.md`)

> **Target Audience:** Server administrators, agencies, and self-hosters.  
> **Operating Systems:** Ubuntu `22.04` / `24.04 LTS` or Debian `12` (`4 GB RAM` recommended, `20 GB` free disk; `2 GB RAM` supported with a `2 GB` swap file when running local builds).  
> **Execution Rule:** Every command below is explicitly labeled with **where** you must run it (`[Run on VPS as root / sudo]` or `[Run on local workstation]`). You do **not** need GitHub Actions or local development tooling to deploy in production. You can install via **`npx @alexsan-dev/san-wa-gateway`** (when Node.js >= 18 is available on the server) or via **`git clone` + `./install.sh`** (zero Node.js required on the server).

---

## 1. Quick Decision Matrix

| Scenario | Database & Redis | Reverse Proxy | Command to Run on Server (`npx` or `./install.sh`) |
| :--- | :--- | :--- | :--- |
| **Quick one-liner (`npx`, Node >= 18)** | Wizard chooses | Wizard chooses | `sudo npx @alexsan-dev/san-wa-gateway` |
| **Fresh single VPS** (zero pre-installed stack) | Bundled Docker containers | Standalone Nginx + Let's Encrypt TLS | `sudo ./install.sh --domain wa.example.com --proxy-mode standalone --tls-email admin@example.com` |
| **Shared VPS / CloudPanel / cPanel / Caddy / Traefik** | Bundled Docker containers | Existing host proxy (`127.0.0.1:3000`) | `sudo ./install.sh --domain wa.example.com --vhost-user <vhost-user> --proxy-mode existing` |
| **External managed / shared PostgreSQL + Redis** | External (`--db-mode external --redis-mode external`) | Standalone Nginx or Existing | `sudo ./install.sh --domain wa.example.com --db-mode external --database-url ... --redis-mode external --redis-url ...` |
| **Interactive Guided Setup (`git clone`)** | Wizard chooses | Wizard chooses | `sudo ./install.sh` |

> **Repairing an existing installation (legacy wrapper):** If the gateway is already installed (for example an older `/usr/local/sbin/san-wa-deploy` wrapper or an existing `shared/.env`), locate the current install root before reinstalling:
>
> ```bash
> # [Run on VPS as root / sudo]
> sudo find /opt /home -maxdepth 5 -path '*/shared/.env' 2>/dev/null
> ```
>
> Then re-run the installer with `--app-dir <directory-containing-shared>` (or `--vhost-user <user>` for CloudPanel). Existing secrets, Docker volumes, releases, and backups are preserved. When `--app-dir` is omitted, the installer auto-detects a single existing installation in `/opt/san-wa`, the deploy user's home, or `/home/*/htdocs/<domain>`; if several are found it stops and asks for `--app-dir`. If an existing PostgreSQL volume is detected without matching secrets, the installer refuses to continue rather than generating mismatched credentials.

---

## 2. Prerequisites Before Starting

1. **DNS Record (`A` / `AAAA`):** Point your domain (for example `wa.example.com`) to your VPS public IP (`<YOUR_VPS_IP>`). Verify propagation before requesting Let's Encrypt certificates:
   ```bash
   # [Run on local workstation or VPS]
   dig +short wa.example.com
   ```
2. **Firewall Ports:** Open **TCP 80** and **TCP 443** on your VPS provider / `ufw` for HTTPS traffic and Let's Encrypt HTTP-01 challenges. PostgreSQL, Redis, and WAHA never open public ports.
3. **Host Swap (Recommended on 2 GB VPS):**
   ```bash
   # [Run on VPS as root / sudo]
   fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
   echo '/swapfile none swap sw 0 0' >> /etc/fstab
   ```
4. **If Using External PostgreSQL 16+ / Redis 7+:** Prepare database credentials and Redis `noeviction` configuration first by following [docs/EXTERNAL_SERVICES.md](./EXTERNAL_SERVICES.md).

---

## 3. Step-by-Step Server Installation

Both installation methods execute the exact same server-first installer and accept the exact same CLI flags.

### Step 3.1 — Choose Your Installation Method

#### Method 1 — Quick Install via `npx` *(Requires Node.js >= 18 on the server)*

```bash
# [Run on VPS as root / sudo]
sudo npx @alexsan-dev/san-wa-gateway

# Optional subcommand syntax or nvm/fnm PATH preservation:
# sudo env "PATH=$PATH" npx @alexsan-dev/san-wa-gateway install
```

#### Method 2 — Direct Install via `git clone` & `./install.sh` *(Zero Node.js required on the server)*

```bash
# [Run on VPS as root / sudo]
apt-get update && apt-get install -y git
git clone https://github.com/alexsan-dev/san_wa_gateway.git /opt/san-wa-src
cd /opt/san-wa-src
sudo ./install.sh
```

> `./install.sh` (and the `npx` wrapper) automatically installs missing host prerequisites (`curl`, `git`, `sudo`, `openssl`, `tar`, `ca-certificates`, Docker Engine, and the Docker Compose v2 plugin unless `--no-install-docker` is passed).

### Step 3.2 — Preview Without Modifying Your System (Optional Dry-Run)

```bash
# [Run on VPS as root / sudo]
# Option A (npx — no root required for --dry-run):
npx @alexsan-dev/san-wa-gateway --dry-run --non-interactive \
  --domain wa.example.com \
  --admin-email admin@example.com

# Option B (git clone):
./install.sh --dry-run --non-interactive \
  --domain wa.example.com \
  --admin-email admin@example.com
```

### Step 3.3 — Run the Installer

> Note: Every flag example below can start with either `sudo npx @alexsan-dev/san-wa-gateway` (Method 1) or `sudo ./install.sh` (Method 2). Pass `--build-local` whenever prebuilt GHCR images are not yet published or you want to build containers directly from source.

#### Path A: Interactive Wizard (Recommended for First Install)

```bash
# [Run on VPS as root / sudo]
sudo npx @alexsan-dev/san-wa-gateway
# or from cloned repo:
sudo ./install.sh
```

The wizard prompts for:
- Public HTTPS hostname (`wa.example.com`),
- Target vhost user (leave empty for dedicated `san-wa` user at `/opt/san-wa`),
- Proxy mode (`existing` vs `standalone` Nginx + Let's Encrypt),
- Loopback container proxy port (`127.0.0.1:3000` by default),
- PostgreSQL mode (`bundled` or `external`),
- Redis mode (`bundled` or `external`),
- Initial administrator email,
- Prebuilt GHCR multi-arch images (`default`) vs local source build (`--build-local`).

#### Path B: Non-Interactive Standalone VPS (Bundled DB + Nginx + TLS)

```bash
# [Run on VPS as root / sudo]
sudo ./install.sh \
  --domain wa.example.com \
  --proxy-mode standalone \
  --tls-email admin@example.com \
  --db-mode bundled \
  --redis-mode bundled \
  --admin-email admin@example.com \
  --non-interactive
```

#### Path C: Existing Vhost User (CloudPanel, Plesk, cPanel, Shared Host)

When hosting alongside Mailcow, PHP sites, or multiple virtual hosts under an existing panel user `<vhost-user>`, mount SAN WhatsApp Gateway cleanly inside `/home/<vhost-user>/htdocs/<domain>` and keep your host reverse proxy untouched:

```bash
# [Run on VPS as root / sudo]
sudo ./install.sh \
  --domain wa.example.com \
  --vhost-user <vhost-user> \
  --proxy-mode existing \
  --proxy-port 3000 \
  --db-mode bundled \
  --redis-mode bundled \
  --admin-email admin@example.com \
  --non-interactive
```

> Wait: if port `3000` is already bound on `127.0.0.1` by another app on the same server, pass `--proxy-port 3100` (or any free loopback port) and mirror that port in your vhost snippet.

#### Path D: External PostgreSQL 16+ & External Redis 7+

```bash
# [Run on VPS as root / sudo]
sudo ./install.sh \
  --domain wa.example.com \
  --proxy-mode standalone \
  --tls-email admin@example.com \
  --db-mode external \
  --database-url "postgresql://san_wa:<db-password>@db.example.com:5432/san_whatsapp_api?sslmode=require" \
  --redis-mode external \
  --redis-url "rediss://:<redis-password>@redis.example.com:6379/2" \
  --non-interactive
```

`install.sh` performs TCP connectivity pre-flight checks against external PostgreSQL and Redis hosts before writing host configuration files.

---

## 4. Configuring Existing Reverse Proxies (`--proxy-mode existing`)

When running in `existing` proxy mode, route your HTTPS reverse proxy to `http://127.0.0.1:3000` (or your custom `--proxy-port`) with three strict requirements:
1. Block `/internal/` publicly (`HTTP 403`) so external callers cannot spoof WAHA webhooks.
2. Disable proxy buffering (`proxy_buffering off;`, `proxy_cache off;`, `flush_interval -1`) on `/api/v1/pairing/stream` and `/api/v1/events/stream` SSE endpoints with `proxy_read_timeout 3600s`.
3. Enforce `Referrer-Policy: no-referrer` and `Cache-Control: no-store` on `/pair` and `/api/v1/pairing/*`.

Ready-to-use templates live in the repository under [`infra/proxy-templates/`](../infra/proxy-templates/):

| Proxy | Template File |
| :--- | :--- |
| CloudPanel / Panel Nginx Vhost | [`infra/proxy-templates/cloudpanel-vhost-snippet.conf`](../infra/proxy-templates/cloudpanel-vhost-snippet.conf) |
| Standalone Nginx | [`infra/proxy-templates/nginx-standalone.conf`](../infra/proxy-templates/nginx-standalone.conf) |
| Caddy v2 | [`infra/proxy-templates/Caddyfile`](../infra/proxy-templates/Caddyfile) |
| Traefik v3 | [`infra/proxy-templates/traefik-dynamic.yml`](../infra/proxy-templates/traefik-dynamic.yml) |

In CloudPanel: **Sites -> `wa.example.com` -> Vhost**, paste the contents of `cloudpanel-vhost-snippet.conf` inside the HTTPS `server { ... }` block (replacing `__PROXY_PORT__` with `3000` or your chosen port), save, and run `nginx -t && systemctl reload nginx`.

---

## 5. Complete Installer CLI Options (`npx @alexsan-dev/san-wa-gateway --help` / `./install.sh --help`)

Every flag below works identically with both `sudo npx @alexsan-dev/san-wa-gateway` and `sudo ./install.sh`:

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--domain <fqdn>` | Prompted | Public HTTPS domain without scheme (e.g. `wa.example.com`) |
| `--vhost-user <user>` | Dedicated `san-wa` | Mount inside an existing panel/vhost Linux user |
| `--deploy-user <user>` | `san-wa` | Dedicated Linux user created when `--vhost-user` is omitted |
| `--app-dir <path>` | Auto-detected existing root, `/opt/san-wa`, or `/home/<vhost-user>/htdocs/<domain>` | Installation root for `releases/`, `current`, `shared/.env`, `backups/` |
| `--proxy-port <port>` | `3000` | Loopback port on `127.0.0.1` exposed by internal `proxy` container |
| `--proxy-mode <mode>` | `existing` | `existing` (CloudPanel/Caddy/Traefik) or `standalone` Nginx |
| `--tls-email <email>` | Empty | Run Certbot Let's Encrypt in `standalone` mode |
| `--db-mode <mode>` | `bundled` | `bundled` (Docker PostgreSQL 16) or `external` |
| `--database-url <url>` | Rendered for bundled | External PostgreSQL URI (required with `--db-mode external`) |
| `--redis-mode <mode>` | `bundled` | `bundled` (Docker Redis 7) or `external` |
| `--redis-url <url>` | Rendered for bundled | External Redis URI (required with `--redis-mode external`) |
| `--build-local` | Off (GHCR pull) | Build `api` and `dashboard` Docker images locally from source |
| `--with-landing` | Off | Enable the optional public landing page on `/` (admin console moves to `/dashboard`) |
| `--no-landing` | On (default) | Disable public landing page (`/` opens console/login directly) |
| `--admin-email <email>` | `admin@<domain>` | Initial admin account email |
| `--admin-password <pass>` | Random 24 chars | Initial admin password (`>= 12` chars; saved in `shared/.env`) |
| `--no-install-docker` | Off | Abort instead of auto-installing Docker Engine from `get.docker.com` |
| `--reset-env` | Off | Back up existing `shared/.env` and write fresh secrets |
| `--skip-start` | Off | Write host config and files without pulling/starting containers |
| `--non-interactive` | Off | Fail instead of prompting interactively |
| `--dry-run` | Off | Validate flags and print generated config/env (secrets redacted) |

---

## 6. Environment & Configuration Reference (`.env.production.example` & `san-wa.conf.example`)

All production runtime variables live in `<APP_DIR>/shared/.env` (`chmod 600`, rendered from [`.env.production.example`](../.env.production.example)):

| Variable | Example / Default | Purpose |
| :--- | :--- | :--- |
| `COMPOSE_PROFILES` | `bundled-postgres,bundled-redis` or `""` | Activates bundled `postgres` / `redis` Compose containers |
| `IMAGE_REGISTRY` | `ghcr.io/alexsan-dev` | Container registry namespace for prebuilt images |
| `IMAGE_TAG` | `latest` | Pinned GHCR release tag (`latest`, `v0.2.0`, `sha-...`) |
| `POSTGRES_USER` | `san_wa` | Bundled PostgreSQL superuser & backup role |
| `POSTGRES_PASSWORD` | `<random-48-hex>` | Bundled PostgreSQL password |
| `POSTGRES_DB` | `san_whatsapp_api` | Bundled PostgreSQL database name |
| `REDIS_PASSWORD` | `<random-48-hex>` | Password enabling `--requirepass` on bundled Redis 7 |
| `DATABASE_URL` | `postgres://san_wa:<pw>@postgres:5432/san_whatsapp_api` | Drizzle ORM & API/worker PostgreSQL connection URI |
| `REDIS_URL` | `redis://:<pw>@redis:6379/2` | BullMQ queues, distributed QR locks, rate limiting & TOTP anti-replay |
| `NODE_ENV` | `production` | Fastify & Next.js production runtime mode |
| `API_PORT` | `3333` | Internal Fastify HTTP/SSE listen port |
| `API_HOST` | `0.0.0.0` | Container bind address inside Docker `data_net`/`waha_net`/`edge` networks |
| `DASHBOARD_URL` | `https://wa.example.com` | Public dashboard origin used for CORS, CSRF checks, and `/pair#t=...` link generation |
| `API_PUBLIC_URL` | `https://wa.example.com` | Public base URL reported by system metadata |
| `NEXT_PUBLIC_API_URL` | `""` | Empty string enables same-origin `/api/v1/*` requests for portable GHCR images |
| `ENABLE_LANDING_PAGE` | `false` | Optional public open-source landing page on `/` (`true` moves authenticated console overview to `/dashboard`; evaluated at runtime) |
| `PROXY_BIND_ADDR` | `127.0.0.1` | Host loopback bind interface for container Nginx |
| `PROXY_BIND_PORT` | `3000` | Host loopback port proxied by Nginx/Caddy/Traefik/CloudPanel |
| `SSRF_ALLOW_PRIVATE_HTTP` | `false` | Blocks HTTP, loopback, RFC1918, link-local, and Docker DNS egress unless `true` (dev/tests only) |
| `TRUST_PROXY_HOPS` | `2` | Trusted reverse proxy hop count (`2` for standalone Nginx or CloudPanel/Caddy/Traefik in front of the container proxy; `1` only if `api` is behind one proxy) or CIDR/IP list |
| `AUTH_LOCKOUT_MAX_ATTEMPTS` | `5` | Consecutive failed login/2FA attempts before temporary account lockout (`429 ACCOUNT_LOCKED`) |
| `AUTH_LOCKOUT_WINDOW_SECONDS` | `900` | Duration (seconds) of the Redis per-account lockout window |
| `WA_DRIVER` | `waha_gows` | WhatsApp provider (`waha_gows` active; `baileys` and `meta_cloud` fail-closed roadmap placeholders) |
| `WA_DEFAULT_PROVIDER_SESSION` | `default` | Default provider session name for WAHA Core single-session compatibility |
| `WAHA_IMAGE` | `devlikeapro/waha:gows@sha256:...` | Pinned sidecar WhatsApp engine image (swap to WAHA Plus for multi-number) |
| `WAHA_BASE_URL` | `http://waha:3000` | Internal Docker URL to WAHA engine |
| `WAHA_API_KEY` | `<random-48-hex>` | Internal `X-Api-Key` header securing Fastify -> WAHA requests |
| `WAHA_WEBHOOK_SECRET` | `<random-64-hex>` | HMAC SHA-256/512 secret verifying `/internal/webhooks/waha` events |
| `ENCRYPTION_KEY` | `<random-64-hex>` | 32-byte AES-256-GCM key encrypting app secrets & TOTP seeds |
| `ADMIN_SEED_EMAIL` | `admin@example.com` | Initial admin email created by `san-wa seed` |
| `ADMIN_SEED_PASSWORD` | `<random-24-char>` | Initial admin password created by `san-wa seed` |

Host CLI settings live in `/etc/san-wa/san-wa.conf` (`root:root 0640`, documented in [`san-wa.conf.example`](../san-wa.conf.example)): `SAN_WA_APP_DIR`, `SAN_WA_DEPLOY_USER`, `SAN_WA_DOMAIN`, `SAN_WA_PROJECT_NAME`, `SAN_WA_KEEP_RELEASES`, `SAN_WA_BACKUP_RETENTION_DAYS`, `SAN_WA_HEALTH_TIMEOUT_SECONDS`, `SAN_WA_PROXY_PORT`, `SAN_WA_PROXY_MODE`, `SAN_WA_DB_MODE`, `SAN_WA_REDIS_MODE`, and `SAN_WA_BUILD_MODE`.

---

> **Something failed?** Every installer, CLI, API, and CI error prints an `[ERR_*]` code with a link to [TROUBLESHOOTING.md](./TROUBLESHOOTING.md).

## 7. Verify Installation & First Login

```bash
# [Run on VPS as root / sudo]
sudo san-wa status
sudo san-wa doctor
curl -fsS https://wa.example.com/health
```

Next steps:
1. Log in at `https://wa.example.com/login` using the generated admin credentials.
2. Open **Security (`/settings`)** to rotate your password and enable **2FA TOTP**.
3. Open **WhatsApp Sessions (`/sessions`)** to generate a QR pairing link and scan it with WhatsApp.
4. Configure applications & quotas in **Apps & Quotas (`/apps`)**.

See [docs/OPERATIONS.md](./OPERATIONS.md) for day-2 management (`update`, `backup`, `restore`, `rollback`, `reset-password`).
