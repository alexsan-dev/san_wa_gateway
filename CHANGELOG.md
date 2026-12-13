# Changelog

All notable changes to **SAN WhatsApp Gateway** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
