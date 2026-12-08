<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./logos/logo_dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./logos/logo_light.svg" />
  <img alt="SAN WhatsApp Gateway" src="./logos/logo_horizontal.svg" width="360" />
</picture>

### Passerelle WhatsApp Open-Source Multi-Applications, Anti-Ban & Souveraine

*Remplace les SaaS multi-ténants coûteux (type Green-API) par un Control Plane TypeScript rapide (`Fastify + BullMQ + Next.js 15`), pilotant `WAHA GOWS` derrière un port d'abstraction réversible en moins de 30 secondes.*

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-10B981?style=for-the-badge" alt="License MIT" /></a>
  <a href="https://github.com/alexsan-dev/san_whatsapp_api/actions/workflows/deploy.yml"><img src="https://github.com/alexsan-dev/san_whatsapp_api/actions/workflows/deploy.yml/badge.svg" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/Node.js-22_LTS-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js 22" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript Strict" />
  <img src="https://img.shields.io/badge/Fastify-v5-000000?style=for-the-badge&logo=fastify&logoColor=white" alt="Fastify 5" />
  <img src="https://img.shields.io/badge/Next.js-15-000000?style=for-the-badge&logo=nextdotjs&logoColor=white" alt="Next.js 15" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
  <img src="https://img.shields.io/badge/Redis-7_%2B_BullMQ-DC382D?style=for-the-badge&logo=redis&logoColor=white" alt="Redis 7 + BullMQ" />
  <img src="https://img.shields.io/badge/Engine-WAHA_GOWS-10B981?style=for-the-badge&logo=whatsapp&logoColor=white" alt="WAHA GOWS" />
  <img src="https://img.shields.io/badge/OpenAPI-3.1_Contract--First-0EA5E9?style=for-the-badge&logo=openapiinitiative&logoColor=white" alt="OpenAPI 3.1" />
</p>

**[Vue d'ensemble](#architecture--garanties) · [Cas Multi-Apps sur 1 WhatsApp](#guide-dutilisation--multi-apps-sur-un-seul-compte-whatsapp) · [Déploiement VPS & GitHub Actions](#guide-de-déploiement-vps--github-actions) · [Maintenance](#guide-de-maintenance--exploitation) · [Contribuer](./CONTRIBUTING.md)**

</div>

---

## Table des Matières

1. [Architecture & Garanties](#architecture--garanties)
   - [Topologie des Services](#topologie-des-services)
   - [Structure du Monorepo](#structure-du-monorepo)
   - [Garanties Techniques](#garanties-techniques)
2. [Guide d'Utilisation : Multi-Apps sur un Seul Compte WhatsApp](#guide-dutilisation--multi-apps-sur-un-seul-compte-whatsapp)
   - [Étape 1 — Créer et appairer le compte WhatsApp (`default`)](#étape-1--créer-et-appairer-le-compte-whatsapp-default)
   - [Étape 2 — Enregistrer 2 (ou N) applications clientes & quotas](#étape-2--enregistrer-2-ou-n-applications-clientes--quotas)
   - [Étape 3 — Envoyer des messages depuis plusieurs apps sur le même compte](#étape-3--envoyer-des-messages-depuis-plusieurs-apps-sur-le-même-compte)
   - [Étape 4 — Vérifier les webhooks sortants signés (`X-WA-Signature-256`)](#étape-4--vérifier-les-webhooks-sortants-signés-x-wa-signature-256)
   - [Étape 5 — Triggers & Flows Interactifs (`pack`, Menus, Polls)](#étape-5--triggers--flows-interactifs-pack-menus-polls)
3. [Guide de Déploiement VPS & GitHub Actions](#guide-de-déploiement-vps--github-actions)
   - [Topologie VPS Production (Référence Self-Hosted)](#topologie-vps-production-référence-self-hosted)
   - [Configuration DNS & Certificat TLS](#configuration-dns--certificat-tls)
   - [Déploiement Automatique avec GitHub Actions (`gh`)](#déploiement-automatique-avec-github-actions-gh)
   - [Déploiement Manuel en 1 Commande](#déploiement-manuel-en-1-commande)
4. [Guide de Maintenance & Exploitation](#guide-de-maintenance--exploitation)
   - [Commandes d'Administration Quotidiennes](#commandes-dadministration-quotidiennes)
   - [Sauvegardes & Restauration PostgreSQL](#sauvegardes--restauration-postgresql)
   - [Rollback Atomique sous 30 s](#rollback-atomique-sous-30-s)
   - [Gestion Circuit Breaker `timelock_463` & Bascule Driver (`WA_DRIVER`)](#gestion-circuit-breaker-timelock_463--bascule-driver-wa_driver)
   - [Passer à plusieurs numéros WhatsApp (WAHA Plus)](#passer-à-plusieurs-numéros-whatsapp-waha-plus)
5. [Développement Local & Quality Gates](#développement-local--quality-gates)
6. [Open Source, Contribution & Sécurité](#open-source-contribution--sécurité)
7. [Avertissement Légal (WhatsApp / Meta)](#avertissement-légal-whatsapp--meta)

---

## Architecture & Garanties

### Topologie des Services

```mermaid
flowchart LR
  subgraph ClientApps["Applications Clientes (Clés Bearer distinctes)"]
    App1["App Auth OTP\n(Bearer san_live_...1)"]
    App2["App Boutique E-Commerce\n(Bearer san_live_...2)"]
    AdminUI["Admin / Téléphone Appairage\n(/login & /pair#t=...)"]
  end

  NginxHost["Reverse Proxy HTTPS :443\n(Nginx / Caddy / Traefik)\nwa.example.com"]
  Proxy["Compose Proxy :3000 (loopback)"]
  Dash["Dashboard Next.js 15"]
  API["API Control Plane Fastify\n(Quotas ACID + Idempotence + BOLA)"]
  PG[("PostgreSQL 16\n(Réseau internal)")]
  Redis[("Redis 7 + BullMQ\n(1 file/session, concurrency: 1)")]
  Worker["Workers BullMQ\n(Pacing Anti-Ban + Outbox DLQ)"]
  WAHA["Sidecar WAHA GOWS\n(WebSocket Go sans Chromium)"]
  WA(("WhatsApp Web"))

  App1 & App2 & AdminUI --> NginxHost --> Proxy
  Proxy --> Dash
  Proxy --> API
  API <--> PG
  API <--> Redis
  Redis <--> Worker
  Worker <--> PG
  Worker --> WAHA <--> WA
  WAHA -->|Webhook HMAC SHA-512| API
```

### Structure du Monorepo

| Dossier / Fichier | Rôle |
| :--- | :--- |
| [packages/contracts/](./packages/contracts/openapi.yaml) | Contrats OpenAPI 3.1 gelés, enveloppe JSON canonique et schémas Zod partagés (`@san/contracts`) |
| [apps/api/](./apps/api/package.json) | Control Plane HTTP Fastify (`main.ts`), Workers BullMQ Anti-Ban & Outbox (`worker.ts`), Drizzle ORM |
| [apps/dashboard/](./apps/dashboard/package.json) | Interface d'administration Next.js 15 (Dark/Light, SSE temps réel) + canal isolé `/pair` |
| [infra/docker-compose.yml](./infra/docker-compose.yml) | Orchestration 7 conteneurs (`postgres`, `redis`, `waha`, `api`, `worker`, `dashboard`, `proxy`) |
| [infra/scripts/](./infra/scripts/deploy-vps.sh) | Scripts d'exploitation (`deploy-vps.sh`, `setup-gh-secrets.sh`, `run-fitness.mjs`, `audit-magic-values.sh`, `bench-outbound-p99.mjs`) |
| [.github/workflows/deploy.yml](./.github/workflows/deploy.yml) | Pipeline CI/CD complet (Quality Gate PG/Redis + Déploiement atomique SSH conditionnel + Auto-Rollback) |
| [docs/INFRA.md](./docs/INFRA.md) & [docs/RUNBOOKS.md](./docs/RUNBOOKS.md) | Cartographie réseau de référence et fiches de crise (`< 30 s`) |

### Garanties Techniques

- **Multi-Apps sur un même compte WhatsApp sans risque de rafale :** Chaque application dispose de sa propre clé API hachée SHA-256, de ses propres quotas `(app_id × session_id)` et de ses propres logs isolés (**anti-BOLA/IDOR**), tandis que **tous ses messages partagent la même file séquentielle BullMQ (`concurrency: 1`)** liée à la session WhatsApp afin d'espacer naturellement les envois (`composing` + jitter humain + warm-up J1–J30).
- **Idempotence stricte :** `Idempotency-Key` (UUIDv4) obligatoire sur `POST /api/v1/messages` (`409 OPERATION_IN_PROGRESS` si doublon en vol, replay instantané `202` avec `X-Cache-Lookup: HIT`).
- **Appairage QR zéro fuite admin (`/pair#t=...`) :** Token dans le fragment `#t=` (jamais envoyé au serveur HTTP), purge d'URL immédiate, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, verrou Redis mono-spectateur `SET NX` (`409` au 2e onglet), cookie `HttpOnly; SameSite=Strict` et flux SSE sans buffering.
- **Réversibilité `< 30 s` :** Toute communication WhatsApp passe par [WhatsAppProviderPort](./apps/api/src/domain/ports/whatsapp-provider.port.ts) (`WA_DRIVER=waha_gows | baileys | meta_cloud`).

---

## Guide d'Utilisation : Multi-Apps sur un Seul Compte WhatsApp

Ce cas d'usage permet à **plusieurs applications clientes** (ex. *App Auth OTP* envoyant `"Bonjour de MonService Auth, voici votre code : 482910"` et *App Boutique* envoyant `"Bonjour de MaBoutique, votre commande #1042 est confirmée."`) d'utiliser **le même numéro WhatsApp** avec des clés API, quotas, webhooks et journaux séparés.

> **Important avec WAHA Core (version gratuite incluse) :** WAHA Core autorise 1 session nommée **`default`**. Lors de la création de votre session WhatsApp dans le Dashboard, saisissez **`default`** dans le champ « Identifiant session WAHA ». Plusieurs applications SAN peuvent ensuite se connecter simultanément à cette session `default` !

### Étape 1 — Créer et appairer le compte WhatsApp (`default`)

1. Connectez-vous au Dashboard sur `https://wa.example.com/login`.
2. Ouvrez l'onglet **Sessions (`/sessions`)**.
3. Créez une session :
   - **Nom de session :** `Compte Principal Entreprise`
   - **Identifiant session WAHA :** `default`
   - **Proxy sticky :** optionnel
4. Cliquez sur **« Lien QR »**, copiez l'URL `/pair#t=...` générée (valable 180 s, usage mono-spectateur) et ouvrez-la.
5. Sur votre téléphone **WhatsApp → Appareils connectés → Connecter un appareil**, scannez le QR code. Dès l'ouverture, la session passe au statut `active` (`J1/J30`) et affiche le numéro E.164 connecté.
6. Notez l'**UUID de la session** (ex. `SESSION_UUID`).

### Étape 2 — Enregistrer 2 (ou N) applications clientes & quotas

Dans **Applications (`/apps`)** (ou via l'API Admin ci-dessous), créez autant d'applications que nécessaire :

| Application | Usage typique | Limite exemple sur `default` | Clé API générée |
| :--- | :--- | :--- | :--- |
| **App Auth OTP** | Envoi de codes 2FA / connexion | `500/jour` · `15/min` | `SAN_KEY_APP_AUTH` |
| **App Boutique / CRM** | Confirmations commandes & suivi | `300/jour` · `8/min` | `SAN_KEY_APP_BOUTIQUE` |

<details>
<summary>Exemple complet via API Admin (créer 2 apps, 2 clés Bearer et autoriser les 2 sur le même <code>sessionId</code>)</summary>

```bash
BASE="https://wa.example.com"
SESSION_ID="<UUID_SESSION_DEFAULT>"

# 1. Connexion admin (cookie de session)
curl -c cookies.txt -X POST "${BASE}/api/v1/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"VOTRE_MOT_DE_PASSE_ADMIN"}'

# 2. Créer Application A (Auth OTP) & Application B (Boutique)
APP_OTP_ID=$(curl -s -b cookies.txt -X POST "${BASE}/api/v1/apps" \
  -H "Content-Type: application/json" \
  -d '{"name":"App Auth OTP","webhookUrl":"https://auth.example.com/webhooks/wa","webhookSecret":"secret_app_otp_min_16_chars"}' \
  | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(d.data.id)")

APP_SHOP_ID=$(curl -s -b cookies.txt -X POST "${BASE}/api/v1/apps" \
  -H "Content-Type: application/json" \
  -d '{"name":"App Boutique","webhookUrl":"https://shop.example.com/webhooks/wa","webhookSecret":"secret_app_shop_min_16_chars"}' \
  | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));console.log(d.data.id)")

# 3. Générer 1 clé Bearer par application (scopes messages:write + messages:read)
curl -s -b cookies.txt -X POST "${BASE}/api/v1/apps/${APP_OTP_ID}/keys" \
  -H "Content-Type: application/json" -d '{"scopes":["messages:write","messages:read"]}'

curl -s -b cookies.txt -X POST "${BASE}/api/v1/apps/${APP_SHOP_ID}/keys" \
  -H "Content-Type: application/json" -d '{"scopes":["messages:write","messages:read"]}'

# 4. Autoriser LES DEUX applications sur LA MÊME session WhatsApp avec quotas indépendants
curl -s -b cookies.txt -X PUT "${BASE}/api/v1/apps/${APP_OTP_ID}/quotas/${SESSION_ID}" \
  -H "Content-Type: application/json" \
  -d '{"dailyLimit":500,"monthlyLimit":10000,"perMinuteLimit":15}'

curl -s -b cookies.txt -X PUT "${BASE}/api/v1/apps/${APP_SHOP_ID}/quotas/${SESSION_ID}" \
  -H "Content-Type: application/json" \
  -d '{"dailyLimit":300,"monthlyLimit":5000,"perMinuteLimit":8}'

rm -f cookies.txt
```

</details>

### Étape 3 — Envoyer des messages depuis plusieurs apps sur le même compte

Les deux applications ciblent le **même `sessionId`**, chacune avec sa propre clé Bearer et un `Idempotency-Key` UUIDv4 unique :

```bash
# Envoi depuis App Auth OTP
curl -X POST https://wa.example.com/api/v1/messages \
  -H "Authorization: Bearer san_live_CLE_APP_AUTH" \
  -H "Idempotency-Key: $(cat /proc/sys/kernel/random/uuid)" \
  -H "Content-Type: application/json" \
  -d '{
    "sessionId": "<UUID_SESSION_DEFAULT>",
    "to": "+15550100001",
    "payload": {
      "type": "text",
      "text": "Bonjour de MonService Auth, voici votre code : 482910"
    }
  }'

# Envoi simultané depuis App Boutique sur le MÊME compte WhatsApp
curl -X POST https://wa.example.com/api/v1/messages \
  -H "Authorization: Bearer san_live_CLE_APP_BOUTIQUE" \
  -H "Idempotency-Key: $(cat /proc/sys/kernel/random/uuid)" \
  -H "Content-Type: application/json" \
  -d '{
    "sessionId": "<UUID_SESSION_DEFAULT>",
    "to": "+15550100002",
    "payload": {
      "type": "text",
      "text": "Bonjour de MaBoutique, votre commande #1042 est confirmée."
    }
  }'
```

**Ce qui se passe sous le capot :**
1. L'API valide chaque clé Bearer, vérifie le couple `(appId, sessionId)` et décrémente de manière atomique le quota propre à l'application (`HTTP 202 Accepted` en `< 50 ms`).
2. Les deux jobs entrent dans **l'unique file BullMQ de cette session (`concurrency: 1`)** : le worker émet la présence *"en train d'écrire..."*, respecte les délais anti-ban et envoie séquentiellement sans jamais créer de collision ni de burst.
3. Chaque application peut suivre le statut de ses propres messages (`GET /api/v1/messages/:id`), tout en étant bloquée (`403`) sur ceux d'une autre app (isolation BOLA).

### Étape 4 — Vérifier les webhooks sortants signés (`X-WA-Signature-256`)

Lorsqu'un client répond sur WhatsApp ou qu'un vote `poll.vote` arrive, chaque application abonnée à la session reçoit un webhook signé par son propre `webhookSecret` :

```ts
import crypto from 'node:crypto';

export function verifySanWebhook(secret: string, rawBody: string, headerValue: string): boolean {
  const cleaned = headerValue.trim().replace(/^sha256=/i, '').toLowerCase();
  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return (
    cleaned.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(cleaned, 'hex'))
  );
}
```

### Étape 5 — Triggers & Flows Interactifs (`pack`, Menus, Polls)

Dans **Flows (`/flows`)**, vous pouvez activer des scénarios JSONB versionnés déclenchés automatiquement sur les messages entrants (`keyword`, `exact`, `regex`), avec :
- envoi automatique de menus numérotés ou sondages natifs (`poll` avec stockage `getMessage` en PostgreSQL),
- transitions optimistes (`version`),
- appel synchrone vers votre CRM (`webhook_call` timeout 3 s) et file **Outbox + DLQ** rejouable en 1 clic dans `/logs`.

---

## Guide de Déploiement VPS & GitHub Actions

### Topologie VPS Production (Référence Self-Hosted)

| Élément | Configuration Recommandée | Rôle |
| :--- | :--- | :--- |
| **Serveur / OS** | `your-vps.example.com` (`Ubuntu LTS`, `Docker 24+`) | Hébergement souverain (`4 Go+` RAM recommandés) |
| **Domaine HTTPS** | `https://wa.example.com` | Reverse-proxy HTTPS Nginx / Caddy / Traefik (`127.0.0.1:3000`) |
| **Compte Système** | `root@your-vps.example.com` | Services système (`systemd`, Nginx, wrapper `/usr/local/sbin/san-wa-deploy`) |
| **Compte Déploiement** | `<deploy-user>@your-vps.example.com` | Code source, releases atomiques (`/home/<deploy-user>/releases/`) et CI/CD |
| **Variables & Secrets VPS** | `/home/<deploy-user>/shared/.env` (`chmod 600`) | Persistant entre toutes les releases (jamais versionné dans Git) |
| **Démarrage Auto** | `systemctl status san-wa.service` | Relance la stack Docker au redémarrage du VPS |
| **Backups PG Auto** | `/etc/cron.d/san-wa-backup` (`03h15` UTC) | Dumps compressés `.dump` dans `/home/<deploy-user>/backups/postgres/` (7 jours) |

Consultez [docs/INFRA.md](./docs/INFRA.md) pour la cartographie réseau et les directives reverse-proxy complètes.

### Configuration DNS & Certificat TLS

> Avant la première mise en ligne, ajoutez un enregistrement DNS **A** chez votre registrar :
> - **Hôte :** `wa` (sous `example.com`) → **IPv4 :** `<YOUR_VPS_IP>`
>
> Une fois le DNS propagé, émettez votre certificat TLS Let's Encrypt (Certbot, Caddy, ou votre panneau d'hébergement compatible Nginx) pour `wa.example.com`.

### Déploiement Automatique avec GitHub Actions (`gh`)

Le workflow [.github/workflows/deploy.yml](./.github/workflows/deploy.yml) s'exécute automatiquement à chaque `git push` ou Pull Request sur `main` :
1. **`quality_gate` :** lance PostgreSQL 16 + Redis 7 éphémères, construit le monorepo, valide `lint`, `typecheck`, `fitness` (`depcruise`, `madge`, budgets, design tokens, OpenAPI), applique les migrations et exécute tous les tests (`packages/contracts`, `apps/api`, `apps/dashboard`). **Ce job passe à 100 % sans secrets sur tout fork open-source.**
2. **`deploy_vps` :** s'exécute sur `main` uniquement si les 4 secrets VPS obligatoires sont configurés dans votre dépôt ; transfère une archive propre vers `/home/<deploy-user>/releases/<timestamp>_<sha>`, lie `shared/.env`, bascule atomiquement `/home/<deploy-user>/current`, exécute `sudo /usr/local/sbin/san-wa-deploy up`, valide `https://<VPS_DOMAIN>/health` (`200`) et déclenche un **rollback automatique** en cas d'échec.

#### Secrets GitHub à configurer (optionnels — uniquement pour l'auto-déploiement)

| Nom du Secret | Exemple de valeur |
| :--- | :--- |
| `VPS_HOST` | `your-vps.example.com` |
| `VPS_USER` | `deploy` |
| `VPS_PORT` | `22` (optionnel, `22` par défaut) |
| `VPS_DOMAIN` | `wa.example.com` |
| `VPS_SSH_KEY` | Contenu de votre clé SSH privée autorisée sur `<deploy-user>@your-vps.example.com` |

Configurez tous les secrets en une commande avec `gh` :

```bash
# Cloner le dépôt open-source
git clone https://github.com/alexsan-dev/san_whatsapp_api.git
cd san_whatsapp_api

# Authentification gh (si pas déjà actif)
gh auth status

# Injection automatique des secrets GitHub pour votre VPS
./infra/scripts/setup-gh-secrets.sh \
  --host your-vps.example.com \
  --user deploy \
  --domain wa.example.com \
  --key ~/.ssh/id_ed25519
```

### Déploiement Manuel en 1 Commande

Passez les variables d'environnement directement ou créez un fichier local `.env.deploy` (ignoré par Git) :

```bash
VPS_HOST=your-vps.example.com VPS_USER=deploy VPS_DOMAIN=wa.example.com \
  ./infra/scripts/deploy-vps.sh deploy
```

---

## Guide de Maintenance & Exploitation

### Commandes d'Administration Quotidiennes

Toutes les opérations courantes sont accessibles via `<deploy-user>@your-vps.example.com` grâce au wrapper sécurisé `/usr/local/sbin/san-wa-deploy` ou localement via [infra/scripts/deploy-vps.sh](./infra/scripts/deploy-vps.sh) (avec `VPS_HOST` et `VPS_USER` définis dans l'environnement ou `.env.deploy`) :

```bash
# État des 7 conteneurs, release active et consommation RAM/CPU
./infra/scripts/deploy-vps.sh status

# Journaux temps réel / récents par service (api | worker | dashboard | waha | postgres | redis | proxy)
./infra/scripts/deploy-vps.sh logs api 150
./infra/scripts/deploy-vps.sh logs waha 100

# Déclencher une sauvegarde PostgreSQL manuelle immédiate
./infra/scripts/deploy-vps.sh backup
```

### Sauvegardes & Restauration PostgreSQL

Les sauvegardes quotidiennes sont stockées au format custom compressé (`pg_dump -Fc`) dans `/home/<deploy-user>/backups/postgres/`.

```bash
# Sur le VPS (en root) : tester un dump sur un conteneur éphémère sans toucher la prod
docker run -d --rm --name pg-restore-check -e POSTGRES_USER=san_wa -e POSTGRES_PASSWORD=tmp -e POSTGRES_DB=san_whatsapp_api postgres:16-alpine
docker exec -i pg-restore-check pg_restore -U san_wa -d san_whatsapp_api --clean --if-exists < /home/<deploy-user>/backups/postgres/DERNIER_FICHIER.dump
docker rm -f pg-restore-check
```

Pour une procédure de restauration complète en production, voir [docs/RUNBOOKS.md](./docs/RUNBOOKS.md).

### Rollback Atomique sous 30 s

En cas de régression après une mise en ligne, rebasculez instantanément `/home/<deploy-user>/current` sur la release N-1 (5 dernières conservées) :

```bash
./infra/scripts/deploy-vps.sh rollback
# Ou cibler une release précise :
./infra/scripts/deploy-vps.sh rollback 20261207_180207
```

### Gestion Circuit Breaker `timelock_463` & Bascule Driver (`WA_DRIVER`)

- **En cas d'erreur WhatsApp `463` :** La session passe automatiquement en `timelock_463`, sa file BullMQ est mise en pause et la génération de liens QR est bloquée jusqu'à l'échéance de sécurité pour éviter un bannissement permanent. Consultez le Dashboard (`/sessions`) et n'autorisez la reprise qu'après expiration du délai.
- **Basculer de moteur WhatsApp (`waha_gows` → `baileys` ou `meta_cloud`) en `< 30 s` :** Éditez `WA_DRIVER` dans `/home/<deploy-user>/shared/.env` puis exécutez `sudo /usr/local/sbin/san-wa-deploy boot`. Les applications, clés, quotas et flows JSONB restent inchangés.

### Passer à plusieurs numéros WhatsApp (WAHA Plus)

Si vous souhaitez connecter **2 à 20 numéros WhatsApp différents** en parallèle sur le même serveur (avec toujours autant d'apps par numéro) :
1. Remplacez `WAHA_IMAGE=devlikeapro/waha:gows` par votre image/licence `WAHA Plus` dans `/home/<deploy-user>/shared/.env`.
2. Exécutez `sudo /usr/local/sbin/san-wa-deploy up`.
3. Créez de nouvelles sessions dans `/sessions` (laissez l'identifiant WAHA vide pour génération automatique) et attribuez-leur des proxies sticky résidentiels distincts.

---

## Développement Local & Quality Gates

### Prérequis
- Node.js `22+`, `pnpm 10.34.9`
- PostgreSQL `16+` & Redis `7+`

### Installation & Lancement Local

```bash
pnpm install
cp .env.example .env

# Optionnel : PostgreSQL 18 utilisateur local (port 5433)
bash infra/scripts/local-pg.sh start

# Migrations Drizzle & seed admin initial
pnpm --filter @san/api db:migrate
pnpm --filter @san/api db:seed

# Build contrats + services dev
pnpm --filter @san/contracts build
pnpm --filter @san/api dev          # Fastify API sur http://localhost:3333
pnpm --filter @san/api dev:worker   # BullMQ Workers
pnpm --filter @san/dashboard dev    # Next.js 15 sur http://localhost:3000
```

> Les identifiants initiaux de développement et de production sont lus exclusivement depuis `.env` (`ADMIN_SEED_EMAIL` / `ADMIN_SEED_PASSWORD`). Changez-les dès votre première connexion et ne commitez jamais `.env`.

### Vérification Complète & Fitness Functions

```bash
# Build, ESLint, TypeScript strict et Fitness Functions (depcruise, madge, budgets lignes, tokens, OpenAPI)
pnpm -r build && pnpm -r lint && pnpm -r typecheck && pnpm run fitness

# Suites de tests (Contracts, API PG+Redis réels, Dashboard React)
pnpm -r test

# Collection Bruno & Playwright E2E
pnpm exec tsx infra/scripts/run-bruno-local.mjs
pnpm exec playwright test
```

---

## Open Source, Contribution & Sécurité

**SAN WhatsApp Gateway** est publié publiquement sous [licence MIT](./LICENSE). Les contributions communautaires sont encouragées dans le respect des conventions d'architecture et de sécurité :

- **Guide de contribution :** [CONTRIBUTING.md](./CONTRIBUTING.md)
- **Politique de sécurité & signalement privé :** [SECURITY.md](./SECURITY.md)
- **Contrat d'ingénierie pour agents IA & mainteneurs :** [AGENTS.md](./AGENTS.md)
- **Historique des versions :** [CHANGELOG.md](./CHANGELOG.md)

---

## Avertissement Légal (WhatsApp / Meta)

Ce projet est un logiciel open-source indépendant et **n'est ni affilié, ni associé, ni approuvé par WhatsApp LLC ou Meta Platforms, Inc.**  
WhatsApp est une marque déposée appartenant à Meta Platforms, Inc.

- L'utilisation des drivers non officiels basés sur le protocole WhatsApp Web (`waha_gows`, `baileys`) s'effectue **sous votre entière responsabilité**, dans le respect des Conditions Générales d'Utilisation de WhatsApp et des réglementations locales applicables (RGPD, consentement opt-in, anti-spam).
- Pour les usages commerciaux nécessitant une conformité contractuelle officielle Meta, utilisez le port d'abstraction [WhatsAppProviderPort](./apps/api/src/domain/ports/whatsapp-provider.port.ts) et basculez vers le driver officiel `WA_DRIVER=meta_cloud`.
