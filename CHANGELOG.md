# Changelog

Toutes les modifications notables apportées à ce projet sont documentées dans ce fichier.

Le format est basé sur [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/),
et ce projet adhère à la [Gestion sémantique de version (SemVer 2.0.0)](https://semver.org/lang/fr/).

---

## [Unreleased]

### Added
- **Boîte à outils d'auto-provisionnement VPS auto-suffisante :** ajout du modèle [.env.production.example](./.env.production.example), du provisionneur idempotent [provision-vps.sh](./infra/scripts/provision-vps.sh), du bootstrap autonome [bootstrap-vps.sh](./infra/vps/bootstrap-vps.sh) (génération automatique des secrets + installation `openssl`/`tar`/`curl`/`sudo` si absents), du wrapper root complet [san-wa-deploy](./infra/vps/san-wa-deploy) (`app-dir`, `current-release`, `up`, `boot`, `stop`, `restart`, `rollback`, `status`, `logs`, `backup`, `seed`, `doctor`), de l'unité systemd [san-wa.service](./infra/vps/san-wa.service), du cron quotidien [san-wa-backup.cron](./infra/vps/san-wa-backup.cron), du vhost Nginx de référence [nginx-site.conf.template](./infra/vps/nginx-site.conf.template) et du guide complet [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) (référence complète des variables `.env` & PostgreSQL/Redis, section Audit/Diagnostic/Redémarrage/Réinstallation et Fiche #08 dans [docs/RUNBOOKS.md](./docs/RUNBOOKS.md)).
- **Stack de développement locale clé-en-main :** ajout de [infra/docker-compose.dev.yml](./infra/docker-compose.dev.yml) (PostgreSQL 16 + base test, Redis 7, WAHA GOWS bindés sur `127.0.0.1`) et de [infra/postgres/init-dev-dbs.sql](./infra/postgres/init-dev-dbs.sql), ainsi que la documentation des 3 parcours locaux (Docker dev, Docker full-stack, installation native) dans [README.md](./README.md).
- **Préparation Open-Source (Licence MIT) :** ajout des fichiers [LICENSE](./LICENSE), [CONTRIBUTING.md](./CONTRIBUTING.md) et [SECURITY.md](./SECURITY.md).
- **Contrat d'ingénierie Open-Source & Auto-Suffisance pour agents IA :** documentation des 6 invariants obligatoires (zéro-fuite + zéro dérive serveur) dans [AGENTS.md](./AGENTS.md).
- **Scanner de tokens autonome :** [audit-magic-values.sh](./infra/scripts/audit-magic-values.sh) intégré dans [run-fitness.mjs](./infra/scripts/run-fitness.mjs) pour exécution portable en CI et sur tout clone/fork public.

### Changed
- **Durcissement CI/CD & scripts d'exploitation :** détection dynamique `<APP_DIR>` (compatible CloudPanel), tags d'images Docker par release, healthchecks explicites dans [infra/docker-compose.yml](./infra/docker-compose.yml) et [.github/workflows/deploy.yml](./.github/workflows/deploy.yml), commande `restart [service]` et diagnostic enrichi (`doctor` : permissions wrapper/config/sudoers/cron, espace disque, `pg_isready`, `redis-cli ping`), support `SSH_KEY_PATH` et sonde HTTPS multi-tentatives dans [deploy-vps.sh](./infra/scripts/deploy-vps.sh), contrôle wrapper dans [setup-gh-secrets.sh](./infra/scripts/setup-gh-secrets.sh) et détection portable de PostgreSQL dans [local-pg.sh](./infra/scripts/local-pg.sh).
- **Portabilité CI/CD & Documentation :** anonymisation complète de [README.md](./README.md), [docs/INFRA.md](./docs/INFRA.md), [docs/RUNBOOKS.md](./docs/RUNBOOKS.md), [deploy-vps.sh](./infra/scripts/deploy-vps.sh) et [setup-gh-secrets.sh](./infra/scripts/setup-gh-secrets.sh) (placeholders RFC 2606 et support `.env.deploy` local), configuration portable de [playwright.config.ts](./playwright.config.ts), et rendu fork-safe de [.github/workflows/deploy.yml](./.github/workflows/deploy.yml) lorsque les secrets VPS ne sont pas configurés.
- **Hygiène `.gitignore` :** exclusion des répertoires d'atelier locaux (`design/`, `roadmaps/`), rapports Playwright (`test-results/`, `playwright-report/`) et `.env.deploy`.

---

## [0.1.0] - 2026-12-07

### Added
- **Architecture Monorepo Contract-First :** Workspace `pnpm` (`packages/contracts`, `apps/api`, `apps/dashboard`, `bruno/`, `infra/`, `e2e/`), OpenAPI 3.1 généré ([openapi.yaml](./packages/contracts/openapi.yaml)), schémas Zod partagés, collection Bruno (`37` requêtes, `151` assertions) et Fitness Functions (`dependency-cruiser`, `madge --circular`, budgets lignes `<= 300` API & `<= 220` UI, audit design tokens).
- **Base PostgreSQL & Migrations Drizzle :** `13` tables et `27` index (incluant index partiels `UNIQUE` pour idempotence, déduplication inbound et conversations FSM actives) avec script de migration et seed admin initial.
- **Control Plane API & Workers BullMQ (`apps/api`) :**
  - `WhatsAppProviderPort` + `WahaGowsAdapter` + `driver.factory.ts` (`waha_gows`, `baileys`, `meta_cloud`) garantissant une bascule `WA_DRIVER` en `< 30 s`.
  - Moteur Anti-Ban par session (`concurrency: 1`, warm-up J1–J30, présence `composing` + jitter humain, circuit breaker `timelock_463`).
  - Moteur FSM hybride JSONB versionné (mots-clés `"pack"`, choix numérotés, `poll` + store `getMessage`, verrou optimiste `version`, callouts `webhook_call` HMAC) et `WebhookOutboxWorker` avec DLQ & rejeu manuel.
  - Endpoints temps réel SSE (`/api/v1/pairing/stream`, `/api/v1/events/stream`) avec gestion CORS dédiée.
- **Dashboard `High-Density Enterprise` & `/pair` isolé (`apps/dashboard`) :**
  - Design tokens `--san-*` Dark (`#030712`/`#10B981`/`#0EA5E9`) & Light (`#F1F5F9`/`#047857`), 5 états UI non-destructifs, cibles `>= 44×44 px`, `tabular-nums`.
  - Route isolée `/pair#t=...`, vues `/login`, `/`, `/sessions`, `/apps` (clés API & matrice quotas), `/flows` (éditeur + testeur dry-run) et `/logs` (messages, DLQ replay, audit).
- **Vérification & Benchmarks :** Tests d'intégration réels PG/Redis/BullMQ, suite Playwright E2E bout-en-bout (`gateway-e2e.spec.ts`), benchmark HTTP `20` sessions (`p99 = 38.63 ms`), script de charge `infra/k6/outbound-smoke.js`, `README.md`, `docs/INFRA.md` et `docs/RUNBOOKS.md`.

### Changed
- Pipeline hot-path `POST /api/v1/messages` optimisé pour tenir `p99 < 50 ms` sous concurrence (`CTE` SQL atomique mono-requête dans `SendMessageService`, script Lua + pipeline Redis dans `idempotency.ts`, cache Redis `apikey:v1:*` avec invalidation instantanée, pool PG configurable).
- `tokens.css` et `globals.css` migrés vers préfixe source `--san-*` sous Tailwind v4 `@theme inline` avec typographie offline-safe.
- `Dockerfile.dashboard` et `infra/docker-compose.yml` mis à jour pour transmettre `ARG NEXT_PUBLIC_API_URL` au build Next.js et stabiliser le `CLS` du shell d'authentification (`CLS <= 0.0172`, `0` sur `/`).

### Security
- Authentification admin `Argon2id` + cookies `HttpOnly`, limitation de débit dédiée sur `/api/v1/auth/login` (`10/min`) et `/api/v1/pairing/claim` (`15/min`).
- Isolation BOLA/IDOR stricte par `app_id` dérivé de `key_hash` SHA-256 + matrice `app_session_quotas` et cache d'idempotence cloisonné.
- Canal d'appairage QR éphémère durci (`#t=` extrait côté client, purge `history.replaceState`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, cookie `SameSite=Strict`, verrou Redis `SET NX` mono-spectateur, révocation ACID à `open`).
- Webhook interne WAHA restreint au réseau privé (`req.socket.remoteAddress` + `return 403` Nginx) avec validation HMAC (`SHA-256` / `SHA-512`) en temps constant, chiffrement `AES-256-GCM` vérifié (longueur IV/tag), redaction Pino étendue et CORS production sans `localhost`.
