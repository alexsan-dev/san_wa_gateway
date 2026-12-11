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
6. **Self-Sufficient Repository & Zero Ad-Hoc Server Drift:** Never create or hand-edit root wrappers (`/usr/local/sbin/*`), `systemd` units, cron jobs, `sudoers` files, or Nginx vhosts directly on a VPS without versioning them under `./infra/vps/`, making them idempotently installable via `./infra/scripts/provision-vps.sh` and `./infra/vps/bootstrap-vps.sh`, and documenting them in `./docs/DEPLOYMENT.md`, `./docs/INFRA.md`, and `./docs/RUNBOOKS.md`. Any new environment variable added to application code or Compose MUST be synchronized across `.env.example`, `.env.production.example`, and `./docs/DEPLOYMENT.md` (§6), and local development prerequisites (PostgreSQL dev + test DBs, Redis, WAHA) MUST remain reproducible in one command via `./infra/docker-compose.dev.yml` on any fresh public clone.

---

## ARCHITECTURE & VERIFICATION QUICK REFERENCE

- **Monorepo (`pnpm` workspaces):**
  - `./packages/contracts/` — Frozen OpenAPI 3.1 contract (`openapi.yaml`), canonical JSON envelope, and shared Zod schemas (`@san/contracts`). **Contract-First:** edit schemas here first, then run `pnpm run contracts:generate` and `pnpm --filter @san/contracts build`.
  - `./apps/api/` — Fastify v5 Control Plane HTTP/SSE + Drizzle ORM + BullMQ workers (`outbound.worker.ts` with `concurrency: 1` per session, `webhook-outbox.worker.ts` + DLQ) + `WhatsAppProviderPort` (`WA_DRIVER=waha_gows | baileys | meta_cloud`).
  - `./apps/dashboard/` — Next.js 15 App Router UI + Tailwind CSS v4 (`apps/dashboard/src/styles/tokens/tokens.css` `--san-*`) + isolated ephemeral `/pair#t=...` screen.
  - `./infra/` — `docker-compose.yml` (7 production containers), `docker-compose.dev.yml` + `postgres/init-dev-dbs.sql` (local PostgreSQL 16 dev+test, Redis 7, WAHA GOWS), Dockerfiles, Nginx config, `vps/` host provisioning toolkit (`san-wa-deploy`, `bootstrap-vps.sh`, `san-wa.service`, `san-wa-backup.cron`, `nginx-site.conf.template`), and `scripts/` (`provision-vps.sh`, `deploy-vps.sh`, `setup-gh-secrets.sh`, `local-pg.sh`, `audit-magic-values.sh`, `run-fitness.mjs`).
  - `./docs/` & Env Templates — `.env.example` (local dev), `.env.production.example` (production placeholder template rendered by provisioners), `./docs/DEPLOYMENT.md`, `./docs/INFRA.md`, and `./docs/RUNBOOKS.md`.
  - `./bruno/` & `./e2e/` — Bruno API suite and Playwright end-to-end tests.
- **Engineering Budgets:** TypeScript `"strict": true` (zero `any`); file budgets `<= 300` lines (`apps/api/src`, `packages/contracts/src`) and `<= 220` lines (`apps/dashboard/src`); zero dependency cycles; zero real-service mocking of domain logic ("no testing theater").
- **Mandatory Verification Gate (before claiming completion):**
  ```bash
  pnpm -r build && pnpm -r lint && pnpm -r typecheck && pnpm run fitness && pnpm -r test
  # Plus shell syntax check when modifying ./infra/ scripts or wrappers:
  bash -n infra/vps/san-wa-deploy infra/vps/bootstrap-vps.sh infra/scripts/*.sh
  ```
- **Governance & Community Files:** [LICENSE](./LICENSE), [CONTRIBUTING.md](./CONTRIBUTING.md), [SECURITY.md](./SECURITY.md), [README.md](./README.md).

---

## LOCAL SAN HARNESS ROUTING (applies only when `.agents/` is present locally)

> **SAN AI Harness v3.0 (Dual-Harness) :** Orchestration libre via `/model` (`inherit-user-model`). Cycle natif `Plan → Execute` autorisé pour les tâches simples/mono-couche ; workers configurés dans `.agents/models.json` (`san-harness models`). Note : `.agents/` est volontairement exclu de Git (`.gitignore`) pour garder le dépôt public indépendant de l'atelier IA local.

### 1. Principes Directeurs (Légers & Adaptatifs)

1. **Orchestration Adaptative (Dual-Harness) :** Pas de modèle imposé à l'orchestrateur. Tâches simples/mono-couche $\rightarrow$ `Plan → Execute` natif autorisé ; features multi-couches, Studio Duel UI ou audit `san-qa-auditor` $\rightarrow$ **AGY** `swarm(action: "add", model: "<agy.executor>")` ou **OpenCode V2.3** `san_swarm(action: "dispatch")` (ou `subagent` via `.agents/models.json`). `invoke_subagent(Model: "inherit")` évité sous AGY.
2. **Respect des Règles & Alignement :** Honorer `.agents/rules/*.md` ainsi que le contrat open-source en section 0 ci-dessus. Cadrer les choix structurants (`ask_question`/`question`) et capturer les URLs UI (`export_png.mjs --url`) avant toute roadmap ou refonte UI.
3. **Doute Contradictoire & Contract-First :** Pre-Mortem (`san-architect`), contrats OpenAPI/Zod gelés sur chantiers multi-couches, duel UI + audit DOM/PNG (`san-qa-auditor`).
4. **Preuve par le Code :** Zéro `- [x]` sans test réel exécuté (`exit 0`), zéro *testing theater*.
5. **Compaction 120k (Zéro Cache) :** Contexte allégé avec compaction automatique à 120k tokens (`/compact`).

### 2. Table de Routage d'Intention

| Intention Détectée | Skill `san_*` | Worker Dual-Harness | Action Clé |
| :--- | :--- | :--- | :--- |
| *Idéation, cadrage, scoring* | `san_brainstorming` | `san-researcher` | `ask_question` + 2 approches |
| *Roadmap, phases, découpage* | `san_planner` | `san-architect` / `san-researcher` | Alignement, Pre-Mortem, Contract-First |
| *UI/UX, maquette, CSS, tokens* | `san_designer` | `san-designer-worker` / `san-qa-auditor` | `--url`, Studio Duel, 5 états, PNG |
| *Feature, delivery, dev full-stack* | `san_executer` | `san-coder-back` / `san-coder-front` | Plan→Execute ou `swarm`/`san_swarm`, tests |
| *QA, sécurité, audit, tests* | `san_qa_security_expert` | `san-qa-auditor` | OWASP, Fitness, audit DOM |
| *Docker, CI/CD, déploiement* | `san_devops_expert` | `san-ops-devops` | Rollback < 30s, backup testé |
| *Store, ASO, RGPD, légal* | `san_store_legal_expert` | `san-growth-legal` | Conformité code réel |
| *Growth, SEO, acquisition* | `san_growth_expert` | `san-growth-legal` | SEO technique, KPIs |

### 3. Règles Natives (`.agents/rules/`) & Skills
`PROJECT.md` (`always_on`), `PRODUCT.md` (`model_decision`), `BRAND.md`, `API.md`, `LOGO.md` (`glob`).

* **san_backend_expert** — API, transactions DB et idempotence.
* **san_brainstorming** — Idéation produit et scoring matriciel.
* **san_copywriter** — Rédaction UX et micro-copies 5 états.
* **san_design_tokens** — Tokens BRAND vers CSS, Tailwind et TS.
* **san_designer** — Design UI 100% code et canvas stores.
* **san_devops_expert** — Docker, CI/CD, Nginx et backups testés.
* **san_doc_keeper** — SemVer, CHANGELOG et intégrité doc.
* **san_executer** — Delivery full-stack et Quality Gate.
* **san_exporter** — Capture Playwright et export PNG/PDF.
* **san_growth_expert** — SEO local, acquisition et tracking.
* **san_init** — Cadrage initial, règles et isolation Git.
* **san_planner** — Découpage cartésien et gouvernance roadmaps.
* **san_qa_security_expert** — Audit OWASP, tests E2E et validation.
* **san_searcher** — Documentation officielle et Context Shielding.
* **san_store_legal_expert** — Conformité stores App/Play et RGPD.
* **san_subagent_manager** — Calibrage des sous-agents hermétiques.
* **san_ux_ui_expert** — Composants front/mobile, 5 états et 60 fps.
