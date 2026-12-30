# Security Policy (`SECURITY.md`)

## 1. Responsible Vulnerability Disclosure

If you discover a security vulnerability in **SAN WhatsApp Gateway**, **do not open a public GitHub issue**.

Please submit a private report via **GitHub Security Advisories**:
- `https://github.com/alexsan-dev/san_wa_gateway/security/advisories/new`

Include as much actionable detail as possible:
- Affected version or commit SHA (`git rev-parse HEAD`).
- Impacted HTTP endpoint, worker, CLI command, or Dashboard route.
- Minimal reproduction steps or proof-of-concept request.
- Potential security impact (secret exposure, BOLA/IDOR bypass, SSRF, XSS, privilege escalation, etc.).

---

## 2. Built-In Security Controls

- **Administrator Authentication & RFC 6238 TOTP 2FA:** Passwords hashed with `Argon2id`; sessions stored via `HttpOnly` cookies (never exposed in JSON responses) with tracked IP, User-Agent, and `lastSeenAt`, plus individual session revocation. Admins can enforce RFC 6238 6-digit TOTP 2FA encrypted at rest with `AES-256-GCM`, protected against replay via Redis `SET ... NX EX 90`, alongside 8 80-bit keyed HMAC-SHA256-hashed one-time recovery codes consumed atomically inside SQL `FOR UPDATE` transactions. Password rotation updates `passwordChangedAt` and revokes other active sessions when `revokeOtherSessions` is enabled (preserving only the caller's active session), while break-glass `sudo san-wa reset-password` revokes all active sessions.
- **Login Brute-Force, Lockout & CSRF Protection:** Dedicated rate limits on `POST /api/v1/auth/login` (`10/min` outside test environments) and `POST /api/v1/pairing/claim` (`15/min`), backed by Redis per-account lockout (`AUTH_LOCKOUT_MAX_ATTEMPTS`, `AUTH_LOCKOUT_WINDOW_SECONDS`, returning `429 ACCOUNT_LOCKED` + `audit_logs` event) and bounded `TRUST_PROXY_HOPS` parsing (never `trustProxy: true`). Mutating cookie-authenticated endpoints enforce `Origin` / `Sec-Fetch-Site` / `Referer` CSRF validation (`403 CSRF_REJECTED`). Passwords use pinned `Argon2id` parameters (`32 MiB`, `t=3`, `p=1`, max 2 concurrent hashes to stay well inside the `384m` API container limit), password rotation rotates the active session token, and recovery codes carry `80`-bit entropy with keyed HMAC-SHA256 storage. `TOTP_REQUIRED` challenges are issued only **after** verifying both email and `Argon2id` password hash.
- **Outbound SSRF Protection (Default-Deny):** All outbound HTTP egress (webhooks, FSM `webhook_call`, media URLs, session proxies) enforces `SSRF_ALLOW_PRIVATE_HTTP=false` by default in production: plain HTTP, loopback, RFC1918, link-local / cloud metadata (`169.254.169.254`), ULA, internal Docker hostnames, DNS rebinding (pinned IP lookup), and cross-origin redirect secret leakage are blocked (`422 SSRF_BLOCKED`).
- **Fail-Closed Placeholder Drivers:** Only `waha_gows` is active in production. Incomplete stub drivers (`baileys`, `meta_cloud`) fail closed (`501 DRIVER_NOT_IMPLEMENTED`) and reject unsigned inbound webhooks (`401 INVALID_WEBHOOK_SIGNATURE`).
- **API Keys & Multi-App Isolation (Anti-BOLA/IDOR):** Client keys (`san_live_*`) are SHA-256 hashed in PostgreSQL, cached in Redis (`apikey:v1:*`) with immediate invalidation on revocation/suspension, and strictly scoped by `(app_id, session_id)`.
- **Isolated QR Pairing Channel (`/pair#t=...`):** Pairing tokens live solely inside the URL `#t=` fragment (never transmitted in HTTP `GET` logs or server queries), cleared via `history.replaceState`, served with `Referrer-Policy: no-referrer` and `Cache-Control: no-store`, guarded by single-viewer Redis `SET NX` locks (`409` on concurrent viewers), and invalidated on session connection.
- **Network Isolation, Signed Webhooks & Redaction:** `/internal/*` routes return `HTTP 403` at all public reverse proxies and restrict direct calls to private loopback/RFC1918 networks. Webhook payloads verify HMAC (`SHA-256` / `SHA-512`) in constant time (`timingSafeEqual`), and Pino redacts secrets, passwords, and TOTP/recovery codes from logs.

---

## 3. Production Self-Hosting Hardening Checklist

Before exposing a production instance to the Internet:

1. **Rotate Initial Admin Password & Enable 2FA Immediately:** Log into `/settings` right after running `sudo ./install.sh`, update your temporary password (`ADMIN_SEED_PASSWORD`), and enroll TOTP 2FA (storing the 8 recovery codes offline). For break-glass lockout recovery on the server host, use `sudo san-wa reset-password --disable-2fa`.
2. **Keep All Secrets Outside Git (`chmod 600`):** `<APP_DIR>/shared/.env` is generated automatically by `./install.sh` with strong random `POSTGRES_PASSWORD`, `ENCRYPTION_KEY` (`64` hex chars), `WAHA_API_KEY`, and `WAHA_WEBHOOK_SECRET`. Never copy `.env.example` secrets into production.
3. **Restrict Root CLI Privileges:** `/usr/local/sbin/san-wa` must stay `root:root 0750`, `/etc/san-wa/san-wa.conf` `root:root 0640`, `<APP_DIR>/{releases,shared,backups}` `root:root 0750/0700`, and `/etc/sudoers.d/san-wa` `0440` (no `--build-local` via non-root `sudo`). Never hand-edit host wrappers outside the repository.
4. **Isolate Databases & WAHA on Separate Networks:** Bundled `postgres` and `redis` live on `data_net` (`internal: true`) with `--requirepass` (`REDIS_PASSWORD`), isolated from `waha` (`waha_net`, `edge`) with `WAHA_DASHBOARD_ENABLED=false` and `WHATSAPP_SWAGGER_ENABLED=false`. When using external PostgreSQL/Redis, enforce TLS (`?sslmode=require` / `rediss://`) and firewall source-IP allowlists.
5. **Enforce TLS, HSTS, CSP & Proxy Rules:** Terminate HTTPS at Nginx/Caddy/Traefik/CloudPanel using [`./infra/proxy-templates/`](./infra/proxy-templates/), overwriting `X-Forwarded-For` with `$remote_addr` at the edge, blocking `/internal/` with `403`, re-declaring security headers in child `location` blocks, and disabling buffering on SSE endpoints.
6. **Verify Daily Backups & Log Rotation:** Cron runs `sudo san-wa backup` daily (`03:15 UTC`), rotated weekly by `/etc/logrotate.d/san-wa-backup`. Test restores periodically on ephemeral containers per [docs/RUNBOOKS.md](./docs/RUNBOOKS.md).

---

## 4. Known Upstream Advisories

- **Zod `v3.24+` (`GHSA-mrhx-c7xc-m3w5`, patched in Zod `>=4.6.6`):** This repository remains on Zod `v3.24+` because `@asteasolutions/zod-to-openapi@7.x` requires Zod v3. Mitigations in place: strict collection bounds (`max(50)` triggers, `max(100)` states, `max(20)` menu items, `max(12)` poll options), `max(2048)` URL lengths, `max(4096)` text bodies, and reverse-proxy body limits (`64k` on auth/pairing, `1m` default). Migration to Zod v4 is deferred to a dedicated major dependency sprint.
