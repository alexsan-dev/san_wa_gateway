# Local Development & Quality Gates (`docs/DEVELOPMENT.md`)

> **Optional Contributor Guide:** End-users deploying on a production server do **not** need Node.js or pnpm installed locally — see [docs/INSTALL.md](./INSTALL.md).  
> Use this guide when developing features, editing OpenAPI contracts, or running automated quality gates on your local workstation.

---

## 1. Local Paths (3 Standalone Workflows)

### Path A — Hybrid Docker Dependencies + Hot-Reload Node/Next.js (Recommended for Development)

Prerequisites: **Node.js `>= 22.0.0`**, **`pnpm 10.34.9`** (`corepack enable`), **Docker Compose v2**.

```bash
# [Run on local workstation]
# 1. Start PostgreSQL 16 (dev + test DBs on 5433), Redis 7 (6379), and WAHA GOWS (3001) on 127.0.0.1
docker compose -f infra/docker-compose.dev.yml up -d

# 2. Install workspace packages and copy local .env
pnpm install
cp .env.example .env

# 3. Run Drizzle migrations on BOTH development and test databases
pnpm --filter @san/api db:migrate
DATABASE_URL=postgres://san_wa:san_wa_dev@127.0.0.1:5433/san_whatsapp_api_test pnpm --filter @san/api db:migrate

# 4. Seed initial admin and compile shared contracts
pnpm --filter @san/api db:seed
pnpm --filter @san/contracts build

# 5. Start the 3 development processes in separate terminals:
pnpm --filter @san/api dev          # Fastify HTTP/SSE on http://localhost:3333
pnpm --filter @san/api dev:worker   # BullMQ Anti-Ban + Webhook Outbox workers
pnpm --filter @san/dashboard dev    # Next.js 15 Dashboard on http://localhost:3000
```

### Path B — Full Local Container Stack (Zero Host Node.js Required)

```bash
# [Run on local workstation]
PG_PASS="$(openssl rand -hex 16)"
sed \
  -e "s|__COMPOSE_PROFILES__|bundled-postgres,bundled-redis|g" \
  -e "s|__POSTGRES_PASSWORD__|${PG_PASS}|g" \
  -e "s|__DATABASE_URL__|postgres://san_wa:${PG_PASS}@postgres:5432/san_whatsapp_api|g" \
  -e "s|__REDIS_URL__|redis://redis:6379/2|g" \
  -e "s|__WAHA_API_KEY__|$(openssl rand -hex 16)|g" \
  -e "s|__WAHA_WEBHOOK_SECRET__|$(openssl rand -hex 32)|g" \
  -e "s|__ENCRYPTION_KEY__|$(openssl rand -hex 32)|g" \
  -e "s|https://__DOMAIN__|http://localhost:3000|g" \
  -e "s|__PROXY_PORT__|3000|g" \
  -e "s|__ADMIN_EMAIL__|admin@san-gateway.local|g" \
  -e "s|__ADMIN_PASSWORD__|ChangeMe123!Strong|g" \
  .env.production.example > .env

COMPOSE_PROFILES=bundled-postgres,bundled-redis docker compose \
  -f infra/docker-compose.yml \
  -f infra/docker-compose.build.yml \
  up -d --build

docker compose -f infra/docker-compose.yml run --rm --no-deps api node apps/api/dist/infrastructure/db/migrate.js
docker compose -f infra/docker-compose.yml run --rm --no-deps api node apps/api/dist/infrastructure/db/seed.js
```

Open `http://localhost:3000/login` (`admin@san-gateway.local` / `ChangeMe123!Strong`).

### Path C — Native PostgreSQL 16+ & Redis 7+ Without Docker

```bash
# [Run on local workstation — option using local user PostgreSQL cluster on port 5433]
bash infra/scripts/local-pg.sh start
cp .env.example .env
pnpm install
pnpm --filter @san/api db:migrate
DATABASE_URL=postgres://san_wa:san_wa_dev@127.0.0.1:5433/san_whatsapp_api_test pnpm --filter @san/api db:migrate
pnpm --filter @san/api db:seed
```

> Or start system `postgresql` (port `5432`) + `redis-server`, create role `san_wa` + databases `san_whatsapp_api` and `san_whatsapp_api_test`, and update `5433 -> 5432` in `.env`.

---

## 2. Contract-First API Development Workflow

1. Edit shared schemas, canonical error codes, or OpenAPI route definitions in `./packages/contracts/src/`.
2. Regenerate [`./packages/contracts/openapi.yaml`](../packages/contracts/openapi.yaml) and rebuild:
   ```bash
   pnpm run contracts:generate
   pnpm --filter @san/contracts build
   ```
3. Implement backend routes/services under `./apps/api/src/` and Dashboard views/dictionaries (`en/` + `fr/`) under `./apps/dashboard/src/`.

---

## 3. Mandatory Verification Gate

Every Pull Request and release must pass all checks (`exit 0`):

```bash
# Build, ESLint, strict TypeScript, Architectural Fitness Functions & Vitest suites (real PG + Redis)
pnpm -r build && pnpm -r lint && pnpm -r typecheck && pnpm run fitness && pnpm -r test

# Shell syntax check on installer & operational scripts
bash -n install.sh infra/vps/san-wa infra/vps/san-wa-deploy infra/vps/bootstrap-vps.sh infra/scripts/*.sh

# Bruno API suite (44+ specs) & Playwright E2E multi-viewport suite
pnpm exec tsx infra/scripts/run-bruno-local.mjs
pnpm exec playwright test
```

### What `pnpm run fitness` Enforces

- Zero dependency cycles (`madge --circular`) and clean layer boundaries (`.dependency-cruiser.cjs`).
- File line budgets (`<= 300` lines in API/contracts, `<= 220` lines in Dashboard UI modules).
- Zero OpenAPI drift (`packages/contracts/openapi.yaml` matches generator output).
- Design token compliance (`./infra/scripts/audit-magic-values.sh`).
- Valid Docker Compose topology (`bundled-postgres`, `bundled-redis`, zero hardcoded `DATABASE_URL`/`REDIS_URL` in Compose service blocks).
- Full EN/FR i18n dictionary key parity and English-only hygiene outside `apps/dashboard/src/i18n/fr/`.
- Zero public OSS leaks (no private hosts/IPs or machine-local paths).
