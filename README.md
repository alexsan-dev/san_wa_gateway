<p align="center"><img src="https://raw.githubusercontent.com/alexsan-dev/san_wa_gateway/main/logos/logo_icon.svg" alt="SAN WhatsApp Gateway icon" width="96" height="96" /></p>

<h1 align="center">SAN WhatsApp Gateway</h1>

<p align="center"><strong>Production-first, self-hosted Multi-App WhatsApp Gateway (<code>1 WhatsApp Number -&gt; N Apps</code>, Anti-Ban Queues &amp; Hybrid FSM Flows)</strong></p>

<div align="center">

[![npm](https://img.shields.io/npm/v/%40alexsan-dev%2Fsan-wa-gateway.svg?color=CB3837)](https://www.npmjs.com/package/@alexsan-dev/san-wa-gateway)
[![License: MIT](https://img.shields.io/badge/License-MIT-0EA5E9.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933.svg)](./package.json)
[![CI](https://github.com/alexsan-dev/san_wa_gateway/actions/workflows/deploy.yml/badge.svg)](https://github.com/alexsan-dev/san_wa_gateway/actions/workflows/deploy.yml)
[![OpenAPI 3.1](https://img.shields.io/badge/OpenAPI-3.1%20Contract--First-6BA539.svg)](./packages/contracts/openapi.yaml)

</div>

> **Language:** English | [French](README.fr.md)

**SAN WhatsApp Gateway** lets you connect **one WhatsApp number** (or scale to multiple numbers) and share it safely across **multiple independent web/mobile applications** (`E-commerce`, `OTP Auth`, `CRM`, `Support`), each isolated with its own `san_live_*` API key, independent per-app/per-session quotas, signed inbound webhooks, Anti-Ban FIFO queues, and interactive Hybrid FSM keyword flows — administered through a fast Web Dashboard and a Mailcow/Traccar-style server CLI (`san-wa`).


---

## Quickstart

> Linux server (Ubuntu 22.04/24.04 or Debian 12). Native Windows is not supported: use WSL2 for `--dry-run` previews. Full guide: [docs/INSTALL.md](./docs/INSTALL.md).

```bash
# [Run on VPS as root / sudo]
sudo npx @alexsan-dev/san-wa-gateway
```

Something failed? Every `[ERR_*]` diagnostic links to [docs/TROUBLESHOOTING.md](./docs/TROUBLESHOOTING.md).

---

## Table of Contents

- [Troubleshooting (`[ERR_*]` Codes)](./docs/TROUBLESHOOTING.md)
- [What's New (`v0.2.0`)](#whats-new-v020)
- [1. Install on Your Server (5 Minutes)](#1-install-on-your-server-5-minutes)
- [2. Use (Dashboard, 2FA, QR Pairing & Multi-App API)](#2-use-dashboard-2fa-qr-pairing--multi-app-api)
- [3. Maintain (`san-wa` CLI, Backups, Rollback & Updates)](#3-maintain-san-wa-cli-backups-rollback--updates)
- [Documentation Index](#documentation-index)
- [Architecture Overview](#architecture-overview)
- [Optional Local Development & Testing](#optional-local-development--testing)
- [Open Source, Security & Contributing](#open-source-security--contributing)
- [WhatsApp / Meta Legal Disclaimer](#whatsapp--meta-legal-disclaimer)

---

## What's New (`v0.2.0`)

- **One-Command `npx` & Server-First Installer (`./install.sh`) + Unified CLI (`san-wa`):** Install directly on Ubuntu/Debian via `sudo npx @alexsan-dev/san-wa-gateway` or `git clone` + `sudo ./install.sh` (standalone Nginx + Let's Encrypt OR mounted under an existing CloudPanel / Caddy / Traefik vhost via `--vhost-user`) without touching CI/CD.
- **Bundled OR External PostgreSQL & Redis:** Run self-contained Docker profiles (`bundled-postgres`, `bundled-redis`) on a fresh server, or connect directly to external/managed PostgreSQL 16+ and Redis 7+ instances via `--db-mode external` and `--redis-mode external`.
- **Prebuilt Multi-Arch GHCR Containers (`linux/amd64`, `linux/arm64`):** Production installs pull prebuilt `san-wa-api` and `san-wa-dashboard` images from `ghcr.io` by default (pass `--build-local` to build from source).
- **Administrator Security Hardening (`/settings`):** Rotate your admin password, enroll RFC 6238 TOTP 2FA (Google Authenticator, 1Password, Bitwarden) with 8 one-time recovery codes, inspect active IP/User-Agent sessions, and revoke compromised sessions — plus break-glass CLI recovery via `sudo san-wa reset-password --disable-2fa`.
- **English-Default UI + French Switcher & Setup Helper:** 100% English defaults across docs, CLI, and Dashboard (live **EN / FR** toggle in header/login), an interactive **Production Setup Checklist** on `/`, and an in-app **What's New** modal (`CHANGELOG` feed).

---

## 1. Install on Your Server (5 Minutes)

> All installation steps run **directly on your Linux server (Ubuntu 22.04/24.04 or Debian 12)** as `root` or via `sudo`. Choose either method below — **all installer flags work identically with both**.

### Method 1 — Quick Install via `npx` *(Requires Node.js >= 18 on the server)*

```bash
# [Run on VPS as root / sudo]
sudo npx @alexsan-dev/san-wa-gateway

# If Node.js is managed via nvm / fnm, preserve PATH for sudo:
# sudo env "PATH=$PATH" npx @alexsan-dev/san-wa-gateway
```

### Method 2 — Direct Install via `git clone` & `./install.sh` *(Zero Node.js required on the server)*

```bash
# [Run on VPS as root / sudo]
git clone https://github.com/alexsan-dev/san_wa_gateway.git /opt/san-wa-src
cd /opt/san-wa-src
sudo ./install.sh
```

> **Tip:** Both methods run the exact same interactive wizard when launched without flags (configuring `/etc/san-wa/san-wa.conf`, `<APP_DIR>/shared/.env` `chmod 600` with random secrets & generated initial admin password, `/usr/local/sbin/san-wa`, `systemd` auto-boot, daily PostgreSQL backups at `03:15 UTC`, Docker containers, DB migrations, initial admin seeding, and `san-wa doctor`). Pass `--build-local` to compile Docker images directly on the server instead of pulling prebuilt GHCR images, or pass `--with-landing` to serve the optional public open-source landing page at `/` (console moves to `/dashboard`; disabled by default so `/` opens login/console directly).

<details>
<summary>Non-interactive installation examples (work identically with both npx and ./install.sh)</summary>

**Option A — Fresh VPS with Standalone Nginx + Let's Encrypt TLS + Bundled PostgreSQL/Redis:**

```bash
# [Run on VPS as root / sudo]
# Replace `./install.sh` with `npx @alexsan-dev/san-wa-gateway` if using Method 1
# Prerequisite: DNS A/AAAA record for wa.example.com points to this server
sudo ./install.sh \
  --domain wa.example.com \
  --proxy-mode standalone \
  --tls-email admin@example.com \
  --db-mode bundled \
  --redis-mode bundled \
  --admin-email admin@example.com \
  --non-interactive
```

**Option B — Shared Server / Existing Vhost User (CloudPanel, Caddy, Traefik):**

```bash
# [Run on VPS as root / sudo]
sudo npx @alexsan-dev/san-wa-gateway \
  --domain wa.example.com \
  --vhost-user <vhost-user> \
  --proxy-mode existing \
  --db-mode bundled \
  --redis-mode bundled \
  --admin-email admin@example.com \
  --non-interactive
```

Then paste the printed snippet from [`./infra/proxy-templates/cloudpanel-vhost-snippet.conf`](./infra/proxy-templates/cloudpanel-vhost-snippet.conf) (or [`Caddyfile`](./infra/proxy-templates/Caddyfile) / [`traefik-dynamic.yml`](./infra/proxy-templates/traefik-dynamic.yml)) into your HTTPS reverse proxy pointing to `http://127.0.0.1:3000`.

**Option C — External / Managed PostgreSQL 16+ & Redis 7+:**

```bash
# [Run on VPS as root / sudo]
sudo ./install.sh \
  --domain wa.example.com \
  --proxy-mode standalone \
  --tls-email admin@example.com \
  --db-mode external \
  --database-url "postgresql://san_wa:<password>@db.example.com:5432/san_whatsapp_api?sslmode=require" \
  --redis-mode external \
  --redis-url "rediss://:<password>@redis.example.com:6379/2" \
  --non-interactive
```

</details>

Need `--dry-run`, custom paths, or external database setup SQL? Read [**docs/INSTALL.md**](./docs/INSTALL.md) and [**docs/EXTERNAL_SERVICES.md**](./docs/EXTERNAL_SERVICES.md).

---

## 2. Use (Dashboard, 2FA, QR Pairing & Multi-App API)

### Step 1 — Sign In & Harden Your Admin Account (`/settings`)

1. Open `https://wa.example.com/login` and sign in with the email and temporary password printed at the end of `./install.sh` (also saved in `<APP_DIR>/shared/.env`).
2. Follow the **Production Setup Checklist** on `/`, or open **Security (`/settings`)** immediately:
   - **Rotate your password** (minimum 12 chars with uppercase, lowercase, digit, and symbol).
   - **Enable Two-Factor Authentication (RFC 6238 TOTP):** scan the QR code in your Authenticator app, enter the 6-digit code, and **store your 8 one-time recovery codes** offline.
   - Review or revoke active admin sessions at any time.

### Step 2 — Pair Your WhatsApp Number (`/sessions` -> `/pair#t=...`)

1. Open **WhatsApp Sessions** (`/sessions`), enter a label (e.g. `Primary Business Line`), and click **+ New Session**.
2. Click **QR Link** to copy a short-lived signed URL (`https://wa.example.com/pair#t=...`) or open it directly on a phone/screen.
3. Scan the live QR code with **WhatsApp -> Linked Devices -> Link a Device**. The token lives exclusively in the `#t=` URL fragment, enforces a single-viewer Redis lock, and self-destructs on connect.

### Step 3 — Connect Multiple Apps to the Same WhatsApp Number

1. Open **Apps & Quotas** (`/apps`), create **App A** (e.g. `Auth OTP Service`) and **App B** (e.g. `Order Notifications`), copy each generated `san_live_*` key (shown once), and configure per-app quotas (`dailyLimit`, `monthlyLimit`, `perMinuteLimit`) against your session.
2. Send messages from multiple apps through the same `sessionId` — BullMQ enforces `concurrency: 1` per WhatsApp session (`1.2s–3.5s` jitter) to protect the account:

```bash
# App A — Authentication OTP message
curl -X POST https://wa.example.com/api/v1/messages \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer san_live_app_a_secret" \
  -H "Idempotency-Key: 11111111-1111-4111-8111-111111111111" \
  -d '{
    "sessionId": "<SESSION_UUID>",
    "to": "+2250701020304",
    "payload": {
      "type": "text",
      "text": "Hello from Auth Service: your verification code is 482910."
    }
  }'

# App B — Order confirmation via the EXACT SAME WhatsApp number (sessionId)
curl -X POST https://wa.example.com/api/v1/messages \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer san_live_app_b_secret" \
  -H "Idempotency-Key: 22222222-2222-4222-8222-222222222222" \
  -d '{
    "sessionId": "<SESSION_UUID>",
    "to": "+2250701020304",
    "payload": {
      "type": "text",
      "text": "Hello from Shop Store: your order #8841 has shipped."
    }
  }'
```

- **Supported Payloads:** `text`, `image`, `document`, `poll` (native WhatsApp poll), `reaction`.
- **OpenAPI 3.1 Contract & Inbound Signed Webhooks:** The HTTP/SSE specification lives in [`./packages/contracts/openapi.yaml`](./packages/contracts/openapi.yaml). Inbound customer replies execute versioned FSM keyword flows in `/flows` before dispatching HMAC-SHA256 webhooks signed with `X-WA-Signature-256` to each matching app with Redis DLQ replay (`/logs`).

---

## 3. Maintain (`san-wa` CLI, Backups, Rollback & Updates)

All production lifecycle operations use `/usr/local/sbin/san-wa` on the server (`sudo san-wa <command>`):

```bash
# [Run on VPS as root / sudo]
sudo san-wa status                  # Release symlink, 7-day config, container status & /health
sudo san-wa doctor                  # Full audit (permissions, DB SELECT 1, Redis noeviction, /health)
sudo san-wa logs api 150            # Tail logs (api | worker | dashboard | waha | postgres | redis | proxy)
sudo san-wa restart api             # Reload env & recreate one container (or omit service for all)
sudo san-wa backup                  # Compressed pg_dump -Fc + .sha256 checksum
sudo san-wa restore <dump-file>     # Interactive safe DB restore + Drizzle migrate + restart
sudo san-wa update                  # Auto-backup -> pull latest release -> migrate -> healthcheck -> self-update CLI
sudo san-wa check-update            # Check GitHub Releases for a newer version
sudo san-wa rollback                # Revert to previous release (< 30 seconds)
sudo san-wa reset-password --email admin@example.com --disable-2fa  # Break-glass recovery
sudo san-wa whats-new               # Print installed version and release highlights
sudo san-wa mount-vhost --vhost-user <user> --domain <fqdn> --app-dir <path>
sudo san-wa unmount-vhost           # Cleanly detach vhost stack without deleting user files
```

> **Upgrading from an older install?** Re-run `sudo npx @alexsan-dev/san-wa-gateway@latest` (interactive wizard detects your install & latest release) or `sudo npx @alexsan-dev/san-wa-gateway@latest --upgrade`.

Full operations manual and crisis playbooks (`#01` to `#08`): [**docs/OPERATIONS.md**](./docs/OPERATIONS.md) and [**docs/RUNBOOKS.md**](./docs/RUNBOOKS.md).

---

## Documentation Index

| Guide | Audience | Purpose |
| :--- | :--- | :--- |
| [**docs/INSTALL.md**](./docs/INSTALL.md) | System Admins / Self-Hosters | Fresh server install, CloudPanel/Caddy/Traefik vhosts, interactive & CLI flags, env reference |
| [**docs/EXTERNAL_SERVICES.md**](./docs/EXTERNAL_SERVICES.md) | Infrastructure / DBA | External PostgreSQL 16+ & Redis 7+ (`noeviction`) grants, TLS, firewall & migration |
| [**docs/OPERATIONS.md**](./docs/OPERATIONS.md) | Operators | `san-wa` CLI commands, upgrades, driver swaps (`WA_DRIVER`), scaling to WAHA Plus |
| [**docs/RUNBOOKS.md**](./docs/RUNBOOKS.md) | On-Call / Ops | Crisis playbooks (`#01` rollback, `#02` DB restore, `#04` `timelock_463`, `#08` deep triage) |
| [**docs/TROUBLESHOOTING.md**](./docs/TROUBLESHOOTING.md) | Everyone | Fix guide for every `[ERR_*]` code printed by the installer, CLI, API, and CI |
| [**docs/INFRA.md**](./docs/INFRA.md) | Architects / Security | Container topology, `internal`/`edge` networks, memory limits, release tree layout |
| [**docs/CICD_OPTIONAL.md**](./docs/CICD_OPTIONAL.md) | Automation Teams *(Optional)* | SSH setup, `./infra/scripts/provision-vps.sh`, `./infra/scripts/deploy-vps.sh`, GitHub Actions |
| [**docs/DEVELOPMENT.md**](./docs/DEVELOPMENT.md) | Contributors *(Optional)* | Local Docker dev stack, native PG/Redis, Contract-First OpenAPI workflow, Bruno & Playwright |

---

## Architecture Overview

- **Reversible WhatsApp Engine (`WhatsAppProviderPort`):** Controlled by `WA_DRIVER` (`waha_gows` is active and production-ready; `baileys` and `meta_cloud` are intentionally disabled fail-closed roadmap/beta placeholders) behind a clean port in [`./apps/api/src/domain/ports/whatsapp-provider.port.ts`](./apps/api/src/domain/ports/whatsapp-provider.port.ts).
- **Anti-Ban Outbound Engine:** BullMQ workers run with strict **`concurrency: 1` per WhatsApp session**, human-jitter pacing (`1200–3500ms`), Redis Lua distributed idempotency (`24h`), and automatic `463` error circuit breaking (`timelock_463`).
- **Two-Layer Network Isolation:** `postgres`, `redis`, and `waha` never expose host ports; the internal Nginx container binds strictly to `127.0.0.1:${PROXY_BIND_PORT:-3000}` and blocks `/internal/*` with `HTTP 403`.

---

## Optional Local Development & Testing

For contributors working on features or custom forks on a local workstation:

```bash
# [Run on local workstation]
docker compose -f infra/docker-compose.dev.yml up -d
pnpm install
cp .env.example .env
pnpm --filter @san/api db:migrate
DATABASE_URL=postgres://san_wa:san_wa_dev@127.0.0.1:5433/san_whatsapp_api_test pnpm --filter @san/api db:migrate
pnpm --filter @san/api db:seed
pnpm -r build && pnpm -r lint && pnpm -r typecheck && pnpm run fitness && pnpm -r test
```

See [**docs/DEVELOPMENT.md**](./docs/DEVELOPMENT.md) for full instructions including Bruno (`run-bruno-local.mjs`) and Playwright E2E suites.

---

## Open Source, Security & Contributing

- **License:** [MIT License](./LICENSE)
- **Contributing:** [CONTRIBUTING.md](./CONTRIBUTING.md)
- **Security & Vulnerability Disclosure:** [SECURITY.md](./SECURITY.md)
- **AI Contributor Contract:** [AGENTS.md](./AGENTS.md)
- **Release History:** [CHANGELOG.md](./CHANGELOG.md)

---

## WhatsApp / Meta Legal Disclaimer

This project is an independent open-source gateway and is **not affiliated with, associated with, authorized by, endorsed by, or officially connected with WhatsApp LLC or Meta Platforms, Inc.** WhatsApp is a registered trademark of Meta Platforms, Inc.

- Operating unofficial WhatsApp Web drivers (`waha_gows`, `baileys`) is done at **your own risk** and must comply with WhatsApp Terms of Service and applicable privacy/anti-spam laws (GDPR, opt-in consent).
- For commercial workloads requiring official Meta Cloud compliance, watch the roadmap for the upcoming `meta_cloud` driver behind [`WhatsAppProviderPort`](./apps/api/src/domain/ports/whatsapp-provider.port.ts) (currently disabled fail-closed with `501 DRIVER_NOT_IMPLEMENTED`).
