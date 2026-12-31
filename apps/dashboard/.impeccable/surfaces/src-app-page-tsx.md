---
version: 1
slug: "src-app-page-tsx"
primary_target: "src/app/page.tsx"
related_targets: ["src/components/landing/landing-page.tsx"]
---

# Surface Brief: Public Landing Page (`/`)

- **Scope:** `apps/dashboard/src/app/page.tsx` (optional public landing page rendered when `ENABLE_LANDING_PAGE=true`; otherwise `/` keeps legacy Overview/Login behavior and authenticated console lives at `/dashboard` when enabled).
- **Visitor Mode:** Persuade
- **Audience:** Full-stack developers, digital agencies, SMBs, and DevOps self-hosters evaluating a self-hosted MIT open-source multi-app WhatsApp gateway.
- **Job & Primary Action:** Understand `1 WhatsApp Number -> N Apps` multiplexing, verify anti-ban safety & Day-2 ops vs Green-API / Raw WAHA / Evolution API / Meta Cloud, copy `sudo npx @alexsan-dev/san-wa-gateway` (or clone `./install.sh`), inspect GitHub, or jump to Console Sign-In (`/login`).
- **Proof & Content:** Real CLI commands, real `POST /api/v1/messages` shapes, synthetic multi-app quota cells (`OTP AUTH`, `SHOP ORDERS`, `CRM SUPPORT`), honest `waha_gows` active vs `baileys`/`meta_cloud` roadmap placeholders, WhatsApp/Meta ToS disclaimer. No fake star counts, testimonials, or latency benchmarks.
- **Approved Comp:** `.impeccable/mocks/comp-2-ticket-band.png` (Option 2 — Full-Width Ticket Band, approved by user).
- **Constraints:** Strict CSP (`font-src 'self'`, `img-src 'self' data: blob:`), EN/FR key parity, `<= 220` lines per `.ts/.tsx` file, zero magic values outside `src/styles/tokens/`, `>= 44x44px` touch targets, `prefers-reduced-motion: reduce`.
- **Non-literalized details:** Replace the reference 3-shape brand icon with SAN WhatsApp Gateway's own geometric mark adapted to the 3-ink kiosk palette; ensure all comparison table cells state strictly accurate technical facts (e.g., Raw WAHA supports pairing/sessions, Evolution API supports self-hosting and webhooks, Meta Cloud requires business verification & template/per-conversation pricing).

## Direction contract

THESIS: Frame SAN WhatsApp Gateway as a civic kiosk ticket strip of standardized self-hosted dispatch stubs printed in three restricted inks on recycled flecked gray board, refusing dark glowing SaaS hero templates and polite white marketing cards.
OWN-WORLD: Recycled flecked gray-buff board ground (#D7D2C6), three restricted offset inks (night navy ink #1E3A6B, civic vermilion red #C23A2B reserved for active states and 463 breaker/alerts, and depot olive green #5A6F43 for clearance and BullMQ FIFO gate), slight flat print tension, zero photographs, zero drop shadows, zero gradients, geometric grotesque display type locked to single-rule civic borders.
STORY: Visitors immediately recognize per-instance SaaS lock-in and fragile DIY scripts, trace the left-to-right perforated dispatch strip (`01 OTP AUTH`, `02 SHOP ORDERS`, `03 CRM SUPPORT` -> `BULLMQ FIFO · CONCURRENCY 1 · JITTER 1.2-3.5S` -> `WAHA GOWS ACTIVE` -> `463 BREAKER AUTO-PAUSE`, plus empty-rule-box roadmap slots `BAILEYS` and `META CLOUD`), explore the fluid narrative chapters (SaaS/DIY trap, multi-app isolation demo, operator security & `san-wa` CLI), compare honestly against Green-API / Raw WAHA / Evolution API / Meta Cloud, and copy `sudo npx @alexsan-dev/san-wa-gateway` or sign in at `/login`.
FIRST VIEWPORT: Full-width civic kiosk header (SAN mark + `SAN WhatsApp Gateway`, links `Story`, `Queues`, `Compare`, `Install`, `EN/FR`, solid navy `Sign In` button) over a bold horizontal rule; monumental two-line three-ink display headline (`ONE WHATSAPP LINE.` / `EVERY APP ISOLATED.`) and concise single-line subtitle; full-width horizontal CLI ledger strip (`sudo npx @alexsan-dev/san-wa-gateway` + solid red `COPY` button + outlined `GitHub` link); full-width perforated horizontal ticket strip showing `01 OTP AUTH`, `02 SHOP ORDERS`, `03 CRM SUPPORT` feeding into solid depot-green `BULLMQ FIFO` gate -> framed `WAHA GOWS ACTIVE` card -> solid red `463 BREAKER` seal -> dashed divider -> `BAILEYS` and `META CLOUD` roadmap stubs; thick horizontal rule opening directly into `01 / How SAN compares` and the ruled comparison ledger.
FORM: Approved comp `.impeccable/mocks/comp-2-ticket-band.png` inside adopted catalog challenger `vernacular-ephemera-socialist-kiosk-print` (State Kiosk Print), seed:83ef3558b61e5c62.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
