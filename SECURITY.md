# Security Policy (`SECURITY.md`)

## 1. Responsible Vulnerability Disclosure

If you discover a security vulnerability in **SAN WhatsApp Gateway**, **do not open a public GitHub issue**.

Please submit a private report via **GitHub Security Advisories**:
- `https://github.com/alexsan-dev/san_whatsapp_api/security/advisories/new`

Include as much actionable detail as possible:
- Affected version or commit SHA (`git rev-parse HEAD`).
- Impacted HTTP endpoint, worker, CLI command, or Dashboard route.
- Minimal reproduction steps or proof-of-concept request.
- Potential security impact (secret exposure, BOLA/IDOR bypass, SSRF, XSS, privilege escalation, etc.).

---

## 2. Built-In Security Controls

- **Administrator Authentication & RFC 6238 TOTP 2FA:** Passwords hashed with `Argon2id`; sessions stored via `HttpOnly` cookies (never exposed in JSON responses) with tracked IP, User-Agent, and `lastSeenAt`, plus individual session revocation. Admins can enforce RFC 6238 6-digit TOTP 2FA encrypted at rest with `AES-256-GCM`, protected against replay via Redis `SET ... NX EX 90`, alongside 8 SHA-256-hashed one-time recovery codes consumed atomically inside SQL `FOR UPDATE` transactions. Password rotation updates `passwordChangedAt` and revokes other active sessions when `revokeOtherSessions` is enabled (preserving only the caller's active session), while break-glass `sudo san-wa reset-password` revokes all active sessions.
- **Login Brute-Force & Account-Enumeration Protection:** Dedicated rate limits on `POST /api/v1/auth/login` (`10/min` outside test environments) and `POST /api/v1/pairing/claim` (`15/min`). `TOTP_REQUIRED` challenges are issued only **after** verifying both email and `Argon2id` password hash.
- **API Keys & Multi-App Isolation (Anti-BOLA/IDOR):** Client keys (`san_live_*`) are SHA-256 hashed in PostgreSQL, cached in Redis (`apikey:v1:*`) with immediate invalidation on revocation/suspension, and strictly scoped by `(app_id, session_id)`.
- **Isolated QR Pairing Channel (`/pair#t=...`):** Pairing tokens live solely inside the URL `#t=` fragment (never transmitted in HTTP `GET` logs or server queries), cleared via `history.replaceState`, served with `Referrer-Policy: no-referrer` and `Cache-Control: no-store`, guarded by single-viewer Redis `SET NX` locks (`409` on concurrent viewers), and invalidated on session connection.
- **Network Isolation, Signed Webhooks & Redaction:** `/internal/*` routes return `HTTP 403` at all public reverse proxies and restrict direct calls to private loopback/RFC1918 networks. Webhook payloads verify HMAC (`SHA-256` / `SHA-512`) in constant time (`timingSafeEqual`), and Pino redacts secrets, passwords, and TOTP/recovery codes from logs.

---

## 3. Production Self-Hosting Hardening Checklist

Before exposing a production instance to the Internet:

1. **Rotate Initial Admin Password & Enable 2FA Immediately:** Log into `/settings` right after running `sudo ./install.sh`, update your temporary password (`ADMIN_SEED_PASSWORD`), and enroll TOTP 2FA (storing the 8 recovery codes offline). For break-glass lockout recovery on the server host, use `sudo san-wa reset-password --disable-2fa`.
2. **Keep All Secrets Outside Git (`chmod 600`):** `<APP_DIR>/shared/.env` is generated automatically by `./install.sh` with strong random `POSTGRES_PASSWORD`, `ENCRYPTION_KEY` (`64` hex chars), `WAHA_API_KEY`, and `WAHA_WEBHOOK_SECRET`. Never copy `.env.example` secrets into production.
3. **Restrict Root CLI Privileges:** `/usr/local/sbin/san-wa` must stay `root:root 0750`, `/etc/san-wa/san-wa.conf` `root:root 0640`, and `/etc/sudoers.d/san-wa` `0440`. Never hand-edit host wrappers outside the repository.
4. **Isolate Databases & WAHA on Private Networks:** Keep bundled `postgres`, `redis`, and `waha` on the internal Docker network with `WAHA_DASHBOARD_ENABLED=false` and `WHATSAPP_SWAGGER_ENABLED=false`. When using external PostgreSQL/Redis, enforce TLS (`?sslmode=require` / `rediss://`) and firewall source-IP allowlists.
5. **Enforce TLS & Proxy Rules:** Terminate HTTPS at Nginx/Caddy/Traefik/CloudPanel using [`./infra/proxy-templates/`](./infra/proxy-templates/), blocking `/internal/` with `403` and disabling buffering on SSE endpoints.
6. **Verify Daily Backups:** Cron runs `sudo san-wa backup` daily (`03:15 UTC`). Test restores periodically on ephemeral containers per [docs/RUNBOOKS.md](./docs/RUNBOOKS.md).
