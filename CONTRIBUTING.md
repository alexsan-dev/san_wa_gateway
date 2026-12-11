# Contribuer à SAN WhatsApp Gateway

Merci de votre intérêt pour **SAN WhatsApp Gateway**, un projet open-source sous **licence MIT**. Les contributions (correctifs, fonctionnalités, documentation, tests, traductions) sont les bienvenues.

---

## 1. Prérequis Locaux

- **Node.js** `>= 22.0.0`
- **pnpm** `10.34.9` (Corepack : `corepack enable`)
- **Docker Compose v2** (recommandé pour PostgreSQL 16 + Redis 7 + WAHA GOWS), **ou** installations natives **PostgreSQL `16+`** et **Redis `7+`** (voir [README.md](./README.md#développement-local--quality-gates)).

Installation initiale avec la stack Docker de développement :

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

## 2. Architecture & Workflow Contract-First

| Package / Dossier | Rôle |
| :--- | :--- |
| `./packages/contracts/` | Source de vérité OpenAPI 3.1 et schémas Zod (`@san/contracts`) |
| `./apps/api/` | API HTTP/SSE Fastify v5, workers BullMQ Anti-Ban & Outbox, Drizzle ORM |
| `./apps/dashboard/` | Dashboard Next.js 15 (`App Router`, Tailwind CSS v4, tokens `--san-*`) |
| `./bruno/` | Collection de tests API Bruno |
| `./infra/` | `docker-compose.yml`, Dockerfiles, Nginx, scripts de vérification & déploiement |
| `./e2e/` | Tests bout-en-bout Playwright |

Pour toute évolution d'endpoint ou de schéma HTTP :

1. Modifiez d'abord les schémas et registres dans `./packages/contracts/src/`.
2. Régénérez la spécification OpenAPI et recompilez les contrats :
   ```bash
   pnpm run contracts:generate
   pnpm --filter @san/contracts build
   ```
3. Implémentez le code applicatif dans `./apps/api/` et/ou `./apps/dashboard/`.

---

## 3. Quality Gates Obligatoires avant PR

Toute Pull Request doit passer l'ensemble des contrôles suivants sans régression (`exit 0`) :

```bash
pnpm -r build && pnpm -r lint && pnpm -r typecheck && pnpm run fitness && pnpm -r test
```

En complément, lorsque vous modifiez l'API ou l'UI :

```bash
pnpm exec tsx infra/scripts/run-bruno-local.mjs
pnpm exec playwright test
```

> Les fonctions de fitness (`pnpm run fitness`) vérifient l'absence de cycles (`madge --circular`), les frontières architecturales (`dependency-cruiser`), les budgets de lignes (`<= 300` lignes côté API/contrats, `<= 220` lignes côté UI), les design tokens CSS (`./infra/scripts/audit-magic-values.sh`) et la synchronisation exacte de `./packages/contracts/openapi.yaml`.

---

## 4. Règles d'Hygiène Open-Source Publique

Ce dépôt est **public** et destiné à être cloné, forké et auto-hébergé librement. Respectez impérativement ces règles :

1. **Aucune infrastructure privée :** ne commitez jamais de vrai nom d'hôte VPS, adresse IP publique, nom de domaine personnel, utilisateur SSH ou serveur privé. Utilisez exclusivement des placeholders RFC 2606 (`example.com`, `wa.example.com`, `your-vps.example.com`, `<YOUR_VPS_IP>`, `<deploy-user>`).
2. **Aucun secret ni chemin machine locale :** ne commitez jamais `.env`, `.env.deploy`, clés SSH, jetons réels, adresses e-mail personnelles ni chemins absolus (`/home/...`, `/Users/...`, `file:///...`). Utilisez des liens Markdown relatifs (`./...`).
3. **Zéro dépendance à des outils locaux non suivis :** le code, la CI et les scripts ne doivent dépendre que de fichiers versionnés dans Git.
4. **Données de test synthétiques uniquement :** n'utilisez que des numéros et identifiants fictifs dans les tests, fixtures et exemples.
5. **Compatibilité de licence :** toute nouvelle dépendance runtime ajoutée au projet doit utiliser une licence permissive compatible MIT (`MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `ISC`).

---

## 5. Conventions de Commit & Licence

- Préfixes recommandés (Conventional Commits) : `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `security:`.
- Décrivez clairement le comportement attendu, les tests exécutés et l'impact éventuel sur `./packages/contracts/openapi.yaml`.
- En soumettant une Pull Request, vous acceptez que vos contributions soient distribuées sous la [licence MIT](./LICENSE).
