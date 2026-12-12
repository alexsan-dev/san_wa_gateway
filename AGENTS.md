<!-- san_* context (generated) -->
<!-- opencode context (generated) -->
# CONSTITUTION, OPEN-SOURCE CONTRACT & ROUTING (`AGENTS.md`)

---

## 0. PUBLIC OPEN-SOURCE REPOSITORY CONTRACT (MANDATORY FOR ALL AI AGENTS)

> **AUDIENCE & DISTRIBUTION:** **`SAN WhatsApp Gateway` is a PUBLIC OPEN-SOURCE project (MIT License) designed for a wide public audience** of developers, agencies, SMBs, and self-hosters worldwide.  
> Every commit, Pull Request, doc, test, script, and configuration change you make MUST assume immediate public visibility on GitHub (`https://github.com/alexsan-dev/san_whatsapp_api`) and portability across community forks.

Every AI coding agent or human contributor working in this repository MUST strictly enforce these six invariants:

1. **Zero Private Infrastructure Leaks:** Never commit real VPS hostnames, IP addresses, personal domains, SSH usernames, private mail servers, credentials, API tokens, or production `.env` values. Always use RFC 2606 placeholders (`example.com`, `wa.example.com`, `your-vps.example.com`, `<YOUR_VPS_IP>`, `<deploy-user>`). Maintainer-specific deploy targets belong exclusively in gitignored `.env.deploy`, CLI arguments, or GitHub Actions Secrets.
2. **Zero Machine-Local Paths:** Never commit `/home/<user>/...`, `/Users/...`, `C:\...`, or `file:///...` links in source code, tests, configs, or Markdown documentation. Always use repository-relative paths (`./...` or `../...`) and environment variables.
3. **Zero Dependency on Gitignored Local Tooling:** Application builds, scripts, linters, tests, fitness checks, and CI workflows MUST NEVER depend on `.agents/`, `design/`, `roadmaps/`, `.env`, or `.env.deploy`. Every command documented in `package.json` and `.github/workflows/` MUST pass cleanly on a fresh public clone or fork.
4. **Fork-Safe & Portable Engineering:** CI workflows MUST stay green on community forks without repository deployment secrets; shell scripts, Playwright config, Dockerfiles, and Compose manifests MUST work cleanly across standard Linux, macOS, and CI runners.
5. **Public-Audience Quality & Legal Hygiene:** Write clear, generic, self-contained documentation, UI copy, error messages, and code examples using synthetic fixtures only (never real phone numbers, customer emails, or live secrets). Only introduce permissive MIT-compatible runtime dependencies (`MIT`, `Apache-2.0`, `BSD`, `ISC`), and preserve the WhatsApp/Meta ToS disclaimer and `WA_DRIVER` reversibility contract.
6. **Self-Sufficient Repository & Zero Ad-Hoc Server Drift:** Never create or hand-edit root wrappers (`/usr/local/sbin/*`), `systemd` units, cron jobs, `sudoers` files, or Nginx vhosts directly on a VPS without versioning them under `./infra/vps/` or `./install.sh`, keeping them idempotently installable via `./install.sh` (or optional `./infra/scripts/provision-vps.sh`), and documenting them cleanly in `./docs/`. Any new environment variable added to application code or Compose MUST be synchronized across `.env.example`, `.env.production.example`, and `./docs/INSTALL.md` (§6), and local development prerequisites (PostgreSQL dev + test DBs, Redis, WAHA) MUST remain reproducible in one command via `./infra/docker-compose.dev.yml` on any fresh public clone.

---

## ARCHITECTURE & VERIFICATION QUICK REFERENCE

- **Monorepo (`pnpm` workspaces):**
  - `./packages/contracts/` — Frozen OpenAPI 3.1 contract (`openapi.yaml`), canonical JSON envelope, and shared Zod schemas (`@san/contracts`). **Contract-First:** edit schemas here first, then run `pnpm run contracts:generate` and `pnpm --filter @san/contracts build`.
  - `./apps/api/` — Fastify v5 Control Plane HTTP/SSE + Drizzle ORM + BullMQ workers (`outbound.worker.ts` with `concurrency: 1` per session, `webhook-outbox.worker.ts` + DLQ) + `WhatsAppProviderPort` (`WA_DRIVER=waha_gows | baileys | meta_cloud`) + RFC 6238 TOTP 2FA.
  - `./apps/dashboard/` — Next.js 15 App Router UI + Tailwind CSS v4 (`apps/dashboard/src/styles/tokens/tokens.css` `--san-*`) + EN/FR i18n (`apps/dashboard/src/i18n/`) + `/settings` 2FA UI + isolated ephemeral `/pair#t=...` screen.
  - `./bin/` & `./install.sh` & `./infra/` — `npx` CLI wrapper (`bin/san-wa-gateway.mjs`), production-first server installer (`./install.sh`), `san-wa.conf.example`, `docker-compose.yml` (`bundled-postgres` & `bundled-redis` profiles, prebuilt GHCR images), `docker-compose.build.yml` (`--build-local` overlay), `docker-compose.dev.yml` + `postgres/init-dev-dbs.sql`, Dockerfiles, `proxy-templates/` (Nginx, CloudPanel, Caddy, Traefik), `vps/` (`san-wa` unified CLI, `san-wa-deploy` compat symlink, `bootstrap-vps.sh`, `san-wa.service`, `san-wa-backup.cron`, `nginx-site.conf.template`), and `scripts/` (`verify-npm-package.mjs`, `release-npm.sh`, `provision-vps.sh`, `deploy-vps.sh`, `setup-gh-secrets.sh`, `local-pg.sh`, `audit-magic-values.sh`, `run-fitness.mjs`), plus `.github/workflows/publish-npm.yml` for tag-triggered npm publishing.
  - `./docs/` & Env Templates — `.env.example` (local dev), `.env.production.example` (production placeholder template rendered by `./install.sh`), `san-wa.conf.example`, `./docs/INSTALL.md`, `./docs/EXTERNAL_SERVICES.md`, `./docs/OPERATIONS.md`, `./docs/INFRA.md`, `./docs/RUNBOOKS.md`, `./docs/CICD_OPTIONAL.md`, `./docs/DEVELOPMENT.md`.
  - `./bruno/` & `./e2e/` — Bruno API suite and Playwright end-to-end tests.
- **Engineering Budgets:** TypeScript `"strict": true` (zero `any`); file budgets `<= 300` lines (`apps/api/src`, `packages/contracts/src`) and `<= 220` lines (`apps/dashboard/src`); zero dependency cycles; zero real-service mocking of domain logic ("no testing theater").
- **Mandatory Verification Gate (before claiming completion):**
  ```bash
  pnpm -r build && pnpm -r lint && pnpm -r typecheck && pnpm run fitness && pnpm -r test
  # Plus shell syntax check when modifying ./install.sh or ./infra/ scripts:
  bash -n install.sh infra/vps/san-wa infra/vps/san-wa-deploy infra/vps/bootstrap-vps.sh infra/scripts/*.sh
  ```
- **Governance & Community Files:** [LICENSE](./LICENSE), [CONTRIBUTING.md](./CONTRIBUTING.md), [SECURITY.md](./SECURITY.md), [README.md](./README.md).

---

## LOCAL SAN HARNESS ROUTING (applies only when `.agents/` is present locally)

> **SAN AI Harness v3.0 (Dual-Harness):** Free orchestration via `/model` (`inherit-user-model`). Native `Plan -> Execute` is permitted for simple/single-layer tasks; multi-layer features, Studio UI Duels, or `san-qa-auditor` security audits use worker profiles in `.agents/models.json`. Note: `.agents/` is intentionally excluded from Git (`.gitignore`) so the public repository never depends on local AI tooling.

### 1. Core Principles (Lightweight & Adaptive)

1. **Adaptive Dual-Harness Orchestration:** No fixed model imposed on the coordinator. Simple/single-layer tasks may use native `Plan -> Execute`; multi-layer features, UI Duels, or `san-qa-auditor` audits delegate via **AGY** `swarm(action: "add", model: "<agy.executor>")` or **OpenCode** `san_swarm(action: "dispatch")`. Avoid `invoke_subagent(Model: "inherit")` where worker models are configured.
2. **Rules & Alignment:** Follow `.agents/rules/*.md` alongside the public open-source contract in Section 0 above. Align structural choices (`ask_question`) and capture UI baselines before starting roadmaps or UI refactors.
3. **Skeptical Architecture & Contract-First:** Run Pre-Mortem (`san-architect`), freeze OpenAPI/Zod schemas before multi-layer coding, and verify UI changes with live DOM/PNG audits (`san-qa-auditor`).
4. **Proof Before Checkmarks:** Never mark `- [x]` without real test execution (`exit 0`); zero testing theater.
5. **120k Context Discipline:** Keep context lean and compact around 120k tokens (`/compact`).

### 2. Intent Routing Table

| Detected Intent | Skill (`san_*`) | Dual-Harness Worker | Primary Action |
| :--- | :--- | :--- | :--- |
| *Ideation, scoping, scoring* | `san_brainstorming` | `san-researcher` | `ask_question` + 2-approach trade-off |
| *Roadmaps, phases, breakdown* | `san_planner` | `san-architect` / `san-researcher` | Alignment, Pre-Mortem, Contract-First |
| *UI/UX, tokens, visual design* | `san_designer` | `san-designer-worker` / `san-qa-auditor` | `--url`, UI Duel, 5 states, PNG |
| *Full-stack feature delivery* | `san_executer` | `san-coder-back` / `san-coder-front` | Plan->Execute or `swarm`, real tests |
| *QA, OWASP security, audit* | `san_qa_security_expert` | `san-qa-auditor` | OWASP, Fitness, live DOM/PNG check |
| *Docker, CI/CD, ops* | `san_devops_expert` | `san-ops-devops` | Rollback < 30s, verified backups |
| *Store compliance, GDPR, legal* | `san_store_legal_expert` | `san-growth-legal` | Policy alignment against real code |
| *Growth, SEO, acquisition* | `san_growth_expert` | `san-growth-legal` | Technical SEO, metrics |

### 3. Native Rules (`.agents/rules/`) & Skills
`PROJECT.md` (`always_on`), `PRODUCT.md` (`model_decision`), `BRAND.md`, `API.md`, `LOGO.md` (`glob`).

* **san_backend_expert** — API contracts, ACID DB transactions, idempotency.
* **san_brainstorming** — Product ideation and weighted scoring.
* **san_copywriter** — UX microcopy across all 5 UI states.
* **san_design_tokens** — Compile brand tokens to CSS, Tailwind, and TS.
* **san_designer** — Code-first UI design and store screenshots.
* **san_devops_expert** — Docker multi-stage, CI/CD, Nginx, tested backups.
* **san_doc_keeper** — SemVer, CHANGELOG, and documentation sync.
* **san_executer** — Full-stack delivery and deterministic quality gates.
* **san_exporter** — Playwright visual captures and PNG/PDF exports.
* **san_growth_expert** — Technical SEO, acquisition, and analytics events.
* **san_init** — Project bootstrap, rules, and Git hygiene.
* **san_planner** — Structured roadmaps and phase governance.
* **san_qa_security_expert** — OWASP security review, E2E, verification.
* **san_searcher** — Official documentation lookup with Context Shielding.
* **san_store_legal_expert** — App Store / Google Play & GDPR compliance.
* **san_subagent_manager** — Least-privilege subagent design.
* **san_ux_ui_expert** — Web/mobile UI components, 5 states, 60 fps motion.
