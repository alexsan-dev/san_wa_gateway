# Changelog

All notable changes to **SAN WhatsApp Gateway** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.4.1] - 2026-12-31

### Fixed
- **Local Build Permissions & Drizzle Journal Access:** Restored `umask` after `san-wa backup`, normalized staged release permissions in `san-wa update` and `install.sh`, and normalized non-root readable permissions in `infra/docker/Dockerfile.api` and `infra/docker/Dockerfile.dashboard` (fixing `Can't find meta/_journal.json file` under `--build-local`).
- **Fail-Fast Upgrades & Rollback Guard:** Hardened `san-wa update`, `cmd_up`, and `cmd_rollback` in `infra/vps/san-wa` to fail fast on migration, container startup, or healthcheck errors and reliably restore `IMAGE_TAG` and roll back via a subshell guard.
- **GHCR-Before-npm Release Synchronization:** Added workflow-level concurrency serialization in `.github/workflows/release-images.yml`, waited for both `san-wa-api` and `san-wa-dashboard` GHCR manifests before publishing to npm in `.github/workflows/publish-npm.yml` (`[ERR_GHCR_IMAGES_PENDING]` in `docs/TROUBLESHOOTING.md`), and enforced `apps/api/drizzle/meta/_journal.json` in `infra/scripts/verify-npm-package.mjs`.

## [0.4.0] - 2026-12-31

### Added
- **Optional Public Open-Source Landing Page (`ENABLE_LANDING_PAGE`):** Added a State Kiosk Print landing page in `apps/dashboard` featuring self-hosted `.woff2` fonts (compatible with strict `font-src 'self'` CSP), an adapted 3-ink SAN brand mark, interactive multi-app ticket routing strip (`01 OTP AUTH`, `02 SHOP ORDERS`, `03 CRM SUPPORT` -> `BULLMQ FIFO` -> `WAHA GOWS` -> `463 BREAKER` + roadmap `BAILEYS`/`META CLOUD`), honest market comparison ledger (vs Green-API, Raw WAHA, Evolution API, and Meta Cloud / BSPs), 3-chapter narrative, `WhatsAppProviderPort` reversibility cards, 2-tab install snippet (`npx` / `git clone + install.sh`), Day-2 `san-wa` CLI reference, legal disclaimer, and full EN/FR i18n parity (`397` keys).
- **Opt-In Runtime Toggle & Console Routing:** Disabled by default (`ENABLE_LANDING_PAGE=false`) so `/` preserves direct login/console behavior; when enabled at runtime (`force-dynamic`, zero image rebuild needed), `/` renders the landing page and `/dashboard` serves the authenticated overview console (with a back-to-home link on `/login`).
- **Installer, Compose & Docs Sync:** Added `--with-landing` / `--no-landing` flags and interactive wizard prompt to `./install.sh`, `infra/scripts/provision-vps.sh`, and `infra/vps/bootstrap-vps.sh`, synced `ENABLE_LANDING_PAGE` / `SAN_WA_LANDING_PAGE` across `infra/docker-compose.yml`, `.env.example`, `.env.production.example`, `san-wa.conf.example`, `docs/INSTALL.md`, `README.md`, `README.fr.md`, and added hosted toggle instructions to `docs/OPERATIONS.md` (§2b).
- **Impeccable Design Documentation & Tests:** Added `apps/dashboard/PRODUCT.md`, `apps/dashboard/DESIGN.md`, `apps/dashboard/.impeccable/{config.json,design.json,surfaces/src-app-page-tsx.md}`, and unit tests in `apps/dashboard/src/__tests__/landing-page.test.tsx`.

## [0.3.2] - 2026-12-30

### Fixed
- **Session Status Ordering & Startup Reconciliation:** Added `eventTimestampMs` tracking on `session.status` webhooks, monotonic Redis timestamp guards, live WAHA status checks before downgrading `active` sessions to `pairing` or `disconnected`, and automatic startup reconciliation (immediate + 15s delayed retry, preserving explicit `paused` and `timelock_463` states).

### Added
- **Upgrade-Aware Installer Wizard (`install.sh`):** Detects existing server installations, compares installed CLI vs package and latest GitHub Releases versions (3s timeout, skipped in `--dry-run`, `--non-interactive`, or `--no-update-check`), offers a guided 1-step upgrade menu, and adds `--upgrade` to refresh host CLI, `systemd`, `cron`, `logrotate`, and hardened `sudoers` before running `san-wa update --tag v<target>`.
- **CLI Update Checks & Self-Update (`infra/vps/san-wa`):** Added `san-wa check-update` (non-root safe), latest-release notices in `san-wa whats-new`, CLI version drift warnings in `san-wa doctor`, and automatic atomic `/usr/local/sbin/san-wa` refresh during root `san-wa update`.

## [0.3.1] - 2026-12-30

### Fixed
- **GHCR Multi-Arch Build Workflow:** Fixed `.github/workflows/release-images.yml` to pass `file:` instead of `dockerfile:` to `docker/build-push-action@v6`.
- **CI Compose Validation:** Provisioned a temporary `.env` from `.env.production.example` around `docker compose config --quiet` checks in `.github/workflows/deploy.yml`.

## [0.3.0] - 2026-12-30

### Security
- **SSRF Egress Guard:** Added `safeFetch` with DNS pinning, full 128-bit IPv4/IPv6 CIDR blocklist (including NAT64/6to4/Teredo/mapped/metadata), HTTPS enforcement by default, redirect re-validation, cross-origin secret stripping, and `> 64 KiB` body cap returning `422 SSRF_BLOCKED` across webhooks, FSM actions, media, and proxy inputs.
- **Auth, CSRF & Crypto Hardening:** Added `TRUST_PROXY_HOPS` parsing and CSRF pre-handler (`403 CSRF_REJECTED`), Redis atomic Lua admin login lockout (`429 ACCOUNT_LOCKED`), pinned Argon2id concurrency semaphore (`max 2`), active session token rotation on password change, 80-bit keyed HMAC TOTP recovery codes, and linear-time ReDoS regex validation for FSM triggers.
- **Fail-Closed Defaults & Host Isolation:** Enforced `ERR_INSECURE_PROD_DEFAULTS` in production, fail-closed disabled roadmap drivers (`501 DRIVER_NOT_IMPLEMENTED`), `root:root` ownership checks on `APP_DIR`/`releases`/`repo`/`shared/.env`, atomic `install -m 0440` hardened `sudoers`, isolated Docker Compose networks (`data_net`, `waha_net`, `edge`) with pinned `@sha256:` digests, `read_only`, `cap_drop: ALL`, `REDIS_PASSWORD` support, and CSP/HSTS proxy templates.

### Fixed
- **WAHA GOWS `poll.vote` & `@lid` Resolution:** Updated `parseWahaInboundWebhook` to handle nested WAHA GOWS `{ poll, vote, _data }` payloads (retaining flat legacy compatibility), resolve `pollMessageId` across `@lid`/`@c.us` via escaped stanza-ID fallback lookup (`poll-lookup.ts`), resolve 1-to-1 `@lid` senders via `_data.Info.SenderAlt`, avoid fabricating `@c.us` on empty JIDs, and ignore `fromMe`, `message.reaction`, `poll.vote.failed`, `status@broadcast`, and `@newsletter` events cleanly.
- **`san-wa doctor` Connectivity Checks:** Fixed PostgreSQL and Redis probes to execute inside `/app/apps/api` with sanitized errors, bounded timeouts, and `REDIS_PASSWORD` / ownership diagnostics.
- **Outbox & DB Reliability:** Added additive migration `0002_hardening_indexes_and_idempotency.sql` (per-app idempotency uniqueness and query indexes), outbound outbox sweeper, warm-up `DelayedError` deferral, inactive-session quota refund, and deterministic webhook job IDs (`wh-<outboxId>-a<attempt>`).

### Changed
- Upgraded runtime and build dependencies (`next 15.5.31`, `drizzle-orm 0.45.4`, `bullmq 5.81.6`, `sharp 0.35.6`, `vitest 3.2.7`, `@usebruno/cli 4.4.0`) and removed `message.reaction` from default `WHATSAPP_HOOK_EVENTS`.
- Updated Dashboard EN/FR i18n error dictionaries (324 keys parity), labeled `baileys`/`meta_cloud` drivers as roadmap/disabled, added Bruno negative security tests (`422`/`403`), and synced `docs/INSTALL.md`, `docs/OPERATIONS.md`, `docs/RUNBOOKS.md`, `docs/CICD_OPTIONAL.md`, `docs/TROUBLESHOOTING.md`, `SECURITY.md`, `README.md`, and `README.fr.md`.

### Added
- Added `infra/vps/san-wa-backup.logrotate`, `packages/contracts/src/schemas/url.ts`, `apps/api/src/application/inbound/poll-lookup.ts`, and unit/integration security and WAHA GOWS webhook regression suites.

## [0.2.2] - 2026-12-13

### Added
- **SAN Series alignment:** regenerated `logos/` (canonical `logo_icon.svg`, `logo_dark.svg`, `logo_light.svg`, `LOGO.md`), npm-safe README icon header with Quickstart above the fold and 5 badges, French mirror `README.fr.md` with reciprocal language switcher.
- **`docs/TROUBLESHOOTING.md`:** anchored fix guide for every `[ERR_*]` code; `install.sh`, `bin/san-wa-gateway.mjs`, API/worker/db entry points, and the deploy/publish workflows now print `[ERR_CODE]` + Fix + Docs URL on fatal exits.
- Fitness: the SAN Series brand domain signature is allowed inside `logos/` only; `*.fr.md` mirrors are exempt from the English-only accent check.

## [0.2.1] - 2026-12-12

### Added
- **Keyless npm Trusted Publishing (OIDC):** Updated `.github/workflows/publish-npm.yml` to publish `@alexsan-dev/san-wa-gateway` on Node.js 24 (`npm >= 11.5.1`) via GitHub OIDC with cryptographic `--provenance` attestation and optional `NPM_TOKEN` / fork `NPM_TRUSTED_PUBLISHER` variable support.
- **Manual Workflow Dispatch Override:** Added the `ignore_skip_actions` input to `.github/workflows/publish-npm.yml` so manual test releases can bypass `SKIP_ACTIONS` without unpausing push-triggered VPS/GHCR workflows.

### Fixed
- **npm 11 Manifest Normalization:** Normalized root `package.json` `bin["san-wa-gateway"]` to `bin/san-wa-gateway.mjs` (eliminating `npm warn publish` warnings during `npm publish`).

## [0.2.0] - 2026-12-12

### Added
- **Public npm CLI Package (`@alexsan-dev/san-wa-gateway`):** Added `bin/san-wa-gateway.mjs` and strict tarball whitelist (`package.json` `"files"`) so administrators can install directly via `sudo npx @alexsan-dev/san-wa-gateway` alongside `git clone` + `sudo ./install.sh`.
- **Automated npm Release & Safety Tooling:** Added `infra/scripts/verify-npm-package.mjs` (`pnpm run verify:npm` / `prepublishOnly`), `infra/scripts/release-npm.sh` (`pnpm run release:{npm,patch,minor,major}` with `--dry-run` tarball smoke tests), `.github/workflows/publish-npm.yml`, and a `SKIP_ACTIONS` kill-switch gate across GitHub Actions workflows.
- **Server-First Installer (`./install.sh`) & Unified Operations CLI (`/usr/local/sbin/san-wa`):** Mailcow/Traccar-style server setup (`bundled` or `external` PostgreSQL/Redis, `standalone` Nginx+TLS or `--vhost-user` existing reverse proxy mount), `status`, `doctor`, `logs`, `restart`, `up`, `update` (auto-backup + migration + healthcheck + rollback), `rollback`, `backup`, `restore`, `seed`, `reset-password --disable-2fa`, `whats-new`, `mount-vhost`, `unmount-vhost`, and `uninstall`.
- **Docker Compose Profiles & Portable GHCR Multi-Arch Builds:** Isolated `bundled-postgres` and `bundled-redis` profiles in `infra/docker-compose.yml` alongside `infra/docker-compose.build.yml` (`--build-local` fallback), `.github/workflows/release-images.yml` (`linux/amd64` + `linux/arm64` with `NEXT_PUBLIC_API_URL=""`), and `infra/proxy-templates/` (Nginx, CloudPanel, Caddy v2, Traefik v3).
- **Administrator Security Hardening (`/settings`):** Password rotation (`POST /api/v1/auth/password`), native pure-crypto RFC 6238 TOTP 2FA enrollment with QR code + 8 atomic one-time recovery codes (`POST /api/v1/auth/2fa/{setup,enable,disable}`), anti-enumeration `TOTP_REQUIRED` login challenge, Redis replay protection, and active session inspection/revocation (`GET/DELETE /api/v1/auth/sessions`).
- **EN/FR Dashboard i18n, Setup Helper & What's New:** English default across contracts, API responses, CLI, docs, and Dashboard UI with an instant `EN / FR` switcher in headers and `/login`, interactive 5-step **Production Setup Checklist** on `/`, and in-app **What's New** modal backed by `GET /api/v1/system/info`.
- **Modular English Documentation Suite:** Reorganized public docs around **Install -> Use -> Maintain** (`README.md`, `docs/INSTALL.md`, `docs/EXTERNAL_SERVICES.md`, `docs/OPERATIONS.md`, `docs/INFRA.md`, `docs/RUNBOOKS.md`, `docs/CICD_OPTIONAL.md`, `docs/DEVELOPMENT.md`, `CONTRIBUTING.md`, `SECURITY.md`).

### Changed
- Translated all OpenAPI 3.1 descriptions, API `AppError` messages, HTTP error responses, infrastructure scripts, and repository docs into universal English while isolating French Dashboard copy strictly to `apps/dashboard/src/i18n/fr/`.
- Strengthened `infra/scripts/run-fitness.mjs` with shell syntax validation (`bash -n`), Docker Compose profile isolation checks, EN/FR i18n key parity checks, public OSS anti-leak checks, and English-only hygiene gates.

## [0.1.0] - 2026-12-09

### Added
- **Multi-App WhatsApp Gateway (`1 Number -> N Apps`):** Contract-first monorepo (`@san/contracts`, `@san/api`, `@san/dashboard`) connecting one or multiple WhatsApp numbers to independent client applications with `san_live_*` SHA-256 API keys and per-`(app_id, session_id)` quotas (`dailyLimit`, `monthlyLimit`, `perMinuteLimit`).
- **Anti-Ban Engine & Outbound Queue:** BullMQ queues with strict `concurrency: 1` per WhatsApp session, `1200–3500ms` human jitter, Lua atomic quota + 24h idempotency (`Idempotency-Key`), and automatic `463` error circuit breaker (`timelock_463`).
- **Isolated QR Pairing (`/pair#t=...`):** Fragment-only short-lived tokens, `Referrer-Policy: no-referrer`, single-viewer Redis lock (`409`), live SSE status streaming, and automatic session invalidation upon connection.
- **Hybrid FSM Engine & Signed Webhooks:** Versioned interactive keyword flows (`reply_menu`, numeric choice routing, webhook/HTTP calls, handoff/timeout) with outbox delivery (`HMAC-SHA256` `X-San-Signature`) and DLQ manual replay (`/logs`).
- **Open-Source Foundation & Hardening:** MIT License, private `/internal/webhooks/waha` IP + constant-time HMAC verification, `AES-256-GCM` secret encryption, Pino secret redaction, 44+ Bruno API specs, and Playwright E2E/DOM audit suite.
