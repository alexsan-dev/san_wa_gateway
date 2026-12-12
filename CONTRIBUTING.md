# Contributing to SAN WhatsApp Gateway

Thank you for your interest in **SAN WhatsApp Gateway**, an open-source project released under the **MIT License**. Bug fixes, documentation improvements, tests, and new features are always welcome.

---

## 1. Local Development Setup

- **Node.js** `>= 22.0.0`
- **pnpm** `10.34.9` (enable Corepack: `corepack enable`)
- **Docker Compose v2** (recommended for local PostgreSQL 16 + Redis 7 + WAHA GOWS), **or** native **PostgreSQL `16+`** and **Redis `7+`** (see [docs/DEVELOPMENT.md](./docs/DEVELOPMENT.md)).

Quick bootstrap with the local Docker dev stack:

```bash
docker compose -f infra/docker-compose.dev.yml up -d
pnpm install
cp .env.example .env
pnpm --filter @san/api db:migrate
DATABASE_URL=postgres://san_wa:san_wa_dev@127.0.0.1:5433/san_whatsapp_api_test pnpm --filter @san/api db:migrate
pnpm --filter @san/api db:seed
pnpm --filter @san/contracts build
```

---

## 2. Architecture & Contract-First Workflow

| Package / Directory | Responsibility |
| :--- | :--- |
| `./packages/contracts/` | Single source of truth for OpenAPI 3.1 (`openapi.yaml`) and Zod schemas (`@san/contracts`) |
| `./apps/api/` | Fastify v5 HTTP/SSE Control Plane, BullMQ Anti-Ban & Outbox workers, Drizzle ORM |
| `./apps/dashboard/` | Next.js 15 App Router UI, Tailwind CSS v4 tokens (`--san-*`), EN/FR i18n (`src/i18n/`) |
| `./bruno/` | Bruno API regression test suite |
| `./infra/` | `docker-compose.yml`, `docker-compose.build.yml`, proxy templates, `vps/san-wa`, fitness/helper scripts |
| `./e2e/` | Playwright end-to-end & DOM accessibility tests |

When adding or modifying an API endpoint or DTO:

1. Update schemas, error codes, and path registries under `./packages/contracts/src/`.
2. Regenerate the frozen OpenAPI spec and rebuild contracts:
   ```bash
   pnpm run contracts:generate
   pnpm --filter @san/contracts build
   ```
3. Implement backend logic in `./apps/api/src/` and Dashboard views + both `en/` and `fr/` dictionaries in `./apps/dashboard/src/`.

---

## 3. Mandatory Quality Gates Before Opening a PR

All Pull Requests must pass every check with `exit 0`:

```bash
pnpm -r build && pnpm -r lint && pnpm -r typecheck && pnpm run fitness && pnpm -r test
bash -n install.sh infra/vps/san-wa infra/vps/san-wa-deploy infra/vps/bootstrap-vps.sh infra/scripts/*.sh
```

When touching API routes or UI flows, also run:

```bash
pnpm exec tsx infra/scripts/run-bruno-local.mjs
pnpm exec playwright test
```

> `pnpm run fitness` automatically enforces zero circular dependencies (`madge --circular`), module boundaries (`dependency-cruiser`), file line budgets (`<= 300` lines API/contracts, `<= 220` lines Dashboard UI), design token compliance (`./infra/scripts/audit-magic-values.sh`), OpenAPI zero-drift, Compose profile invariants, EN/FR i18n key parity, public OSS anti-leak rules, and English-only hygiene outside `apps/dashboard/src/i18n/fr/`.

---

## 4. Public Open-Source Hygiene Rules

This repository is **public** and designed to be safely forked and self-hosted worldwide:

1. **Zero Private Infrastructure Leaks:** Never commit real VPS hostnames, IP addresses, personal domains, SSH usernames, or private mail servers. Always use RFC 2606 placeholders (`example.com`, `wa.example.com`, `your-vps.example.com`, `<YOUR_VPS_IP>`, `<deploy-user>`).
2. **Zero Secrets or Machine-Local Paths:** Never commit `.env`, `.env.deploy`, SSH private keys, real tokens, personal emails, or OS-local absolute paths (`/Users/...`). Always use repository-relative links (`./...`).
3. **Zero Dependency on Untracked Tooling:** Builds, tests, fitness scripts, and CI workflows must rely solely on tracked repository files.
4. **Synthetic Fixtures Only:** Only use fictional phone numbers, emails, and secrets in tests, Bruno collections, and documentation examples.
5. **Permissive Licenses:** Any newly added runtime dependency must use an MIT-compatible license (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`).

---

## 5. Commit Conventions & License

- Use Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `security:`).
- Describe behavioral impact, executed checks, and any OpenAPI contract updates in your PR description.
- By submitting a Pull Request, you agree that your contributions are licensed under the [MIT License](./LICENSE).
