# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are full-stack developers, digital agencies, SMBs, and DevOps self-hosters who need to connect 1 to N independent applications (OTP authentication, e-commerce order updates, CRM alerts, customer support) to 1 to 20 self-hosted WhatsApp numbers (`< 5,000` messages/day per number) on a single 4-8 GB RAM Linux VPS.

Secondary users are managed WhatsApp number owners who scan an isolated, single-viewer ephemeral QR pairing link (`/pair#t=...`) in under 30 seconds without accessing the administrator dashboard, plus end customers interacting with keyword menus and native WhatsApp polls.

## Product Purpose

SAN WhatsApp Gateway is a public MIT open-source, self-hosted, multi-app WhatsApp gateway. It replaces per-instance SaaS fees (Green-API), brittle single-script bots (raw WAHA/Baileys setups), and per-conversation BSP markups with a production-first Docker stack, an operator CLI (`san-wa`), and a unified control plane dashboard.

Success means a developer or operator can install the stack in under 5 minutes (`sudo npx @alexsan-dev/san-wa-gateway` or `sudo ./install.sh`), safely share one WhatsApp number across multiple isolated apps, prevent session bans through deterministic outbound pacing, and operate Day-2 updates, backups, and rollbacks without relying on vendor lock-in.

## Positioning

`1 WhatsApp Number -> N Apps` multiplexed safely behind a single self-hosted gateway:

- Isolated `san_live_*` API keys (shown once, hashed at rest) and per-app/per-session daily, monthly, and per-minute quotas.
- Strict `concurrency: 1` BullMQ FIFO outbound queue per WhatsApp session with `1.2s-3.5s` human jitter, progressive warm-up limits, Redis Lua 24h idempotency, and automatic `timelock_463` circuit breaker.
- Ephemeral, single-viewer QR pairing link (`/pair#t=...`) with token stored strictly in the URL fragment, zero-referrer/no-store headers, and Redis lock.
- Versioned Hybrid FSM keyword/poll flows executed before HMAC-SHA256 signed outbound webhooks (`X-WA-Signature-256`) with 1-click Dead Letter Queue (DLQ) replay.
- Reversible `WhatsAppProviderPort` architecture controlled by `WA_DRIVER` (`waha_gows` is active and production-ready; `baileys` and `meta_cloud` are intentionally disabled fail-closed roadmap placeholders returning `501 DRIVER_NOT_IMPLEMENTED`).
- Mailcow/Traccar-style server-first operations (`san-wa status`, `doctor`, `check-update`, `update`, `backup`, `restore`, `rollback < 30s`, `reset-password --disable-2fa`) and administrator RFC 6238 TOTP 2FA with 8 recovery codes.

## Operating Context

Deployed via Docker Compose on Linux (Ubuntu 22.04/24.04 or Debian 12), either behind standalone Nginx + Let's Encrypt TLS or mounted under an existing CloudPanel, Caddy, or Traefik reverse proxy on `127.0.0.1:3000`, using bundled or external PostgreSQL 16+ and Redis 7+ (`noeviction`).

The public landing page is strictly optional and disabled by default (`ENABLE_LANDING_PAGE=false`) so existing installs continue landing directly on the console/login screen. When enabled (`--with-landing` during installation or `ENABLE_LANDING_PAGE=true` in `.env`), `/` serves the public open-source landing page and `/dashboard` serves the authenticated console overview.

## Capabilities and Constraints

- Stack: Next.js 15 App Router, React 19, Tailwind CSS v4, TypeScript strict mode (zero `any`), Zod contracts (`@san/contracts`), Fastify v5 API, Drizzle ORM, BullMQ/Redis 7, PostgreSQL 16.
- Strict Content Security Policy: `font-src 'self'`, `img-src 'self' data: blob:`, zero external CDN font/script stylesheets. All custom fonts must be self-hosted under `public/fonts/`.
- Bilingual EN/FR i18n with exact dictionary key parity (`src/i18n/en/` and `src/i18n/fr/`). English is default; French text exists exclusively inside `src/i18n/fr/` and `README.fr.md`.
- Engineering budgets: every `.ts`/`.tsx` source file under `apps/dashboard/src` (excluding `src/styles/tokens/`) must stay `<= 220` lines; zero hardcoded magic colors/spacings outside `src/styles/tokens/`; zero dependency cycles; MIT-compatible runtime dependencies only.
- Public Open-Source Contract: zero private VPS IPs, personal domains, real phone numbers, SSH usernames, or machine-local paths in tracked files.
- Runtime switching: `ENABLE_LANDING_PAGE` must be evaluated dynamically per request (`force-dynamic`) so prebuilt GHCR images toggle cleanly without rebuilding.

## Brand Commitments

- Official product name: `SAN WhatsApp Gateway` (`san_wa_gateway`).
- Official brand mark: `logos/logo_icon.svg` (Swiss Precision Modular obsidian chassis with `#10B981` emerald messaging core).
- Existing Operate admin console routes (`/dashboard`, `/login`, `/sessions`, `/apps`, `/flows`, `/logs`, `/settings`, `/pair`) remain visually untouched and keep their existing High-Density Enterprise identity.
- Explicit visual guardrails: no generic purple/indigo gradients, no gratuitous glowing neon borders, no soft 3D clay illustrations, no Lorem Ipsum, and no global `select-none` on `<body>`.

## Evidence on Hand

- Public MIT repository: `https://github.com/alexsan-dev/san_wa_gateway`
- Public npm CLI installer: `@alexsan-dev/san-wa-gateway` (`v0.3.2`)
- Container registry: `ghcr.io/alexsan-dev/san-wa-{api,dashboard}`
- Frozen OpenAPI 3.1 contract: `packages/contracts/openapi.yaml`
- Verified CLI commands: `sudo npx @alexsan-dev/san-wa-gateway`, `sudo ./install.sh`, `san-wa status|doctor|check-update|update|backup|restore|rollback|logs|seed|reset-password|whats-new`
- Real API payload shapes (`text`, `image`, `document`, `poll`, `reaction`) and `WhatsAppProviderPort` driver contract.
- Master SVG logos under `logos/` (`logo_icon.svg`, `logo_dark.svg`, `logo_light.svg`, `logo_horizontal.svg`).

Explicit absences (must never be fabricated):
- No live GitHub star counts or download counts.
- No customer logos, deployment counts, or user testimonials.
- No invented latency or throughput benchmarks beyond documented capacity guidance (`< 5,000` msgs/day per number, 4-8 GB VPS, 1-20 numbers).
- No paid SaaS/cloud hosting tier.
- No claim that `baileys` or `meta_cloud` drivers are active today (both are disabled fail-closed roadmap placeholders).

## Product Principles

1. **Production-first sovereignty:** Operators install, upgrade, back up, and roll back directly on their own VPS without vendor lock-in or mandatory CI/CD pipelines.
2. **One number, strict isolation:** Multiple applications share a single WhatsApp number without leaking API keys, quotas, webhooks, or queue throughput across apps.
3. **Safety over spam:** Deterministic FIFO pacing, human jitter, warm-up guardrails, and automatic `timelock_463` circuit breaking protect real phone numbers.
4. **Honest trade-offs:** Clearly distinguish active capabilities (`waha_gows`) from roadmap placeholders (`baileys`, `meta_cloud`) and preserve the WhatsApp/Meta ToS disclaimer.
5. **Opt-in public surface:** Default installs stay focused on operator login; enabling the landing page is an explicit, reversible choice.

## Accessibility & Inclusion

- WCAG AA minimum contrast across dark and light contexts (AAA targeted for primary text/actions).
- Visible keyboard focus rings (`focus-visible:ring-2`) and semantic native `<button>`/`<a>` controls.
- Minimum `44 x 44 px` interactive touch targets across desktop and mobile viewports.
- `font-variant-numeric: tabular-nums` on all numeric metrics, counters, and tables.
- Full compliance with `@media (prefers-reduced-motion: reduce)`.
- Full English/French parity via live language switcher.
