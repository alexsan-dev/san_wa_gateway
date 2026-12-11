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
   - [Provisionnement initial du VPS](#provisionnement-initial-du-vps)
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
| [infra/docker-compose.yml](./infra/docker-compose.yml) | Orchestration production 7 conteneurs (`postgres`, `redis`, `waha`, `api`, `worker`, `dashboard`, `proxy`) |
| [infra/docker-compose.dev.yml](./infra/docker-compose.dev.yml) | Services de développement local sur loopback `127.0.0.1` (PostgreSQL 16 + base test, Redis 7, WAHA GOWS) |
| [infra/scripts/](./infra/scripts/deploy-vps.sh) | Scripts d'exploitation (`provision-vps.sh`, `deploy-vps.sh`, `setup-gh-secrets.sh`, `run-fitness.mjs`, `audit-magic-values.sh`, `bench-outbound-p99.mjs`) |
| [infra/vps/](./infra/vps/san-wa-deploy) | Wrapper root `san-wa-deploy`, bootstrap idempotent, unité systemd, cron de backup et vhost Nginx |
| [.github/workflows/deploy.yml](./.github/workflows/deploy.yml) | Pipeline CI/CD complet (Quality Gate PG/Redis + Déploiement atomique SSH conditionnel + Auto-Rollback) |
| [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) | Guide pas-à-pas de zéro à production (PostgreSQL/Redis conteneurisés, secrets, TLS, GitHub Actions, dépannage) |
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

> **Guide complet pas-à-pas : [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).**  
> PostgreSQL et Redis sont des **conteneurs Docker** : n'installez aucun serveur PostgreSQL/Redis sur l'hôte. Le provisionneur crée les volumes, les secrets et le wrapper root ; les migrations sont appliquées automatiquement à chaque déploiement.

### Provisionnement initial du VPS

Sur un VPS Ubuntu/Debian vierge, depuis votre poste :

```bash
# 1. Clé SSH dédiée au compte de déploiement (jamais root)
ssh-keygen -t ed25519 -C "san-wa-deploy" -f ~/.ssh/san_wa_deploy

# 2. Provisionnement idempotent (Docker, wrapper root, systemd, Nginx, TLS)
./infra/scripts/provision-vps.sh \
  --host your-vps.example.com \
  --domain wa.example.com \
  --deploy-user san-wa \
  --deploy-key ~/.ssh/san_wa_deploy \
  --admin-email admin@example.com \
  --install-docker \
  --tls-email admin@example.com
```

Le provisionneur installe `/usr/local/sbin/san-wa-deploy`, `/etc/san-wa/gateway.conf`, `san-wa.service`, le cron de backup, le sudoers restreint et génère `shared/.env` avec des secrets aléatoires. Il est idempotent : `shared/.env`, les releases et les volumes Docker sont conservés. S'il détecte un `shared/.env` existant (home ou `htdocs/<domaine>`), il réutilise son répertoire parent au lieu d'en créer un nouveau.

- **VPS déjà utilisé / ancien wrapper cassé :** relancez simplement le provisionneur ; il remplace le wrapper sans configuration et conserve vos secrets détectés.
- **CloudPanel / cPanel :** ajoutez `--skip-nginx --app-dir /home/<deploy-user>/htdocs/<domaine>` et configurez le reverse proxy du panneau vers `http://127.0.0.1:3000`.
- **Secrets incomplets ou base vide :** `--reset-env` remplace `shared/.env` après une sauvegarde `.bak`. Ne l'utilisez pas si PostgreSQL contient déjà des données avec l'ancien mot de passe.
- **Dry run :** `--dry-run` valide le plan et masque les secrets.
- Le guide détaille ensuite le seed admin, les secrets GitHub, le premier déploiement et le dépannage.

### Topologie VPS Production (Référence Self-Hosted)

| Élément | Configuration Recommandée | Rôle |
| :--- | :--- | :--- |
| **Serveur / OS** | `your-vps.example.com` (`Ubuntu LTS`, `Docker 24+`) | Hébergement souverain (`4 Go+` RAM recommandés) |
| **Domaine HTTPS** | `https://wa.example.com` | Reverse-proxy HTTPS Nginx / Caddy / Traefik (`127.0.0.1:3000`) |
| **Compte Système** | `root@your-vps.example.com` | Services système (`systemd`, Nginx, wrapper `/usr/local/sbin/san-wa-deploy`) |
| **Compte Déploiement** | `<deploy-user>@your-vps.example.com` | Code source, releases atomiques (`<APP_DIR>/releases/`) et CI/CD |
| **Répertoire applicatif** | `<APP_DIR>` (défaut `/home/<deploy-user>`, CloudPanel via `--app-dir`) | Source de vérité lue par la CI via `san-wa-deploy app-dir` |
| **Variables & Secrets VPS** | `<APP_DIR>/shared/.env` (`chmod 600`) | Persistant entre toutes les releases (jamais versionné dans Git) |
| **Démarrage Auto** | `systemctl status san-wa.service` | Relance la stack Docker au redémarrage du VPS |
| **Backups PG Auto** | `/etc/cron.d/san-wa-backup` (`03h15` UTC) | Dumps `.dump` + `.sha256` dans `<APP_DIR>/backups/postgres/` (7 jours) |

Consultez [docs/INFRA.md](./docs/INFRA.md) pour la cartographie réseau et les directives reverse-proxy complètes.

### Configuration DNS & Certificat TLS

> Avant la première mise en ligne, ajoutez un enregistrement DNS **A** chez votre registrar :
> - **Hôte :** `wa` (sous `example.com`) → **IPv4 :** `<YOUR_VPS_IP>`
>
> Une fois le DNS propagé, émettez votre certificat TLS Let's Encrypt (Certbot, Caddy, ou votre panneau d'hébergement compatible Nginx) pour `wa.example.com`.

### Déploiement Automatique avec GitHub Actions (`gh`)

Le workflow [.github/workflows/deploy.yml](./.github/workflows/deploy.yml) s'exécute automatiquement à chaque `git push` ou Pull Request sur `main`. Le job de déploiement ne s'exécute qu'après le quality gate et après provisionnement du VPS :
1. **`quality_gate` :** lance PostgreSQL 16 + Redis 7 éphémères, construit le monorepo, valide `lint`, `typecheck`, `fitness` (`depcruise`, `madge`, budgets, design tokens, OpenAPI), applique les migrations et exécute tous les tests (`packages/contracts`, `apps/api`, `apps/dashboard`). **Ce job passe à 100 % sans secrets sur tout fork open-source.**
2. **`deploy_vps` :** s'exécute sur `main` uniquement si les 4 secrets VPS obligatoires sont configurés dans votre dépôt ; lit `<APP_DIR>` via `sudo san-wa-deploy app-dir`, transfère une archive propre vers `<APP_DIR>/releases/<timestamp>_<sha>`, lie `shared/.env`, puis le wrapper construit des images taguées, applique les migrations Drizzle, démarre la stack, attend `/health`, bascule `<APP_DIR>/current` et conserve 5 releases. La CI valide ensuite `https://<VPS_DOMAIN>/health` (`200`) et déclenche un **rollback automatique** vers la release précédente en cas d'échec.

#### Secrets GitHub à configurer (optionnels — uniquement pour l'auto-déploiement)

| Nom du Secret | Exemple de valeur |
| :--- | :--- |
| `VPS_HOST` | `your-vps.example.com` |
| `VPS_USER` | `deploy` |
| `VPS_PORT` | `22` (optionnel, `22` par défaut) |
| `VPS_DOMAIN` | `wa.example.com` |
| `VPS_SSH_KEY` | Contenu de votre clé SSH privée autorisée sur `<deploy-user>@your-vps.example.com` |

> Aucun secret `VPS_APP_DIR` n'est nécessaire : la CI interroge le wrapper (`san-wa-deploy app-dir`) et fonctionne donc aussi avec un chemin CloudPanel personnalisé. En l'absence de secrets, le job de déploiement est simplement sauté ; le quality gate reste vert sur les forks.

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

Passez les variables d'environnement directement ou créez un fichier local `.env.deploy` (ignoré par Git, accepte aussi `SSH_KEY_PATH`) :

```bash
VPS_HOST=your-vps.example.com VPS_USER=deploy VPS_DOMAIN=wa.example.com \
  ./infra/scripts/deploy-vps.sh deploy

# Créer l'admin initial (idempotent, séparé du déploiement)
./infra/scripts/deploy-vps.sh seed
```

Le script lit `<APP_DIR>` depuis le wrapper du VPS : aucun chemin local à maintenir. Si le wrapper est absent, il s'arrête avec un message explicite renvoyant vers `provision-vps.sh`.

---

## Guide de Maintenance & Exploitation

### Commandes d'Administration Quotidiennes

Toutes les opérations courantes sont accessibles via `<deploy-user>@your-vps.example.com` grâce au wrapper sécurisé `/usr/local/sbin/san-wa-deploy` ou localement via [infra/scripts/deploy-vps.sh](./infra/scripts/deploy-vps.sh) (avec `VPS_HOST` et `VPS_USER` définis dans l'environnement ou `.env.deploy`) :

```bash
# État des 7 conteneurs, release active et healthcheck
./infra/scripts/deploy-vps.sh status

# Journaux récents par service (api | worker | dashboard | waha | postgres | redis | proxy)
./infra/scripts/deploy-vps.sh logs api 150
./infra/scripts/deploy-vps.sh logs waha 100

# Redémarrer un service ciblé ou toute la stack (sans rebuild, recharge shared/.env)
./infra/scripts/deploy-vps.sh restart api
./infra/scripts/deploy-vps.sh restart

# Déclencher une sauvegarde PostgreSQL manuelle immédiate (+ checksum)
./infra/scripts/deploy-vps.sh backup

# Créer l'admin initial si absent
./infra/scripts/deploy-vps.sh seed

# Diagnostic complet (wrapper, config, sudoers, cron, disque, PG, Redis, /health)
./infra/scripts/deploy-vps.sh doctor
```

Pour l'**audit complet des logs** (`journalctl`, `/var/log/nginx/error.log`, `san-wa-backup.log`), l'inspection PG/Redis, le redémarrage des démons hôtes (`systemd`, `nginx`, `docker`) et la réinstallation idempotente des services hôtes, consultez **Section 10.1** de [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) et la **Fiche #08** de [docs/RUNBOOKS.md](./docs/RUNBOOKS.md).

### Sauvegardes & Restauration PostgreSQL

Les sauvegardes quotidiennes sont stockées au format custom compressé (`pg_dump -Fc`) dans `<APP_DIR>/backups/postgres/`, avec un checksum `.sha256` et une rétention de 7 jours.

```bash
# Sur le VPS (en root) : tester un dump sur un conteneur éphémère sans toucher la prod
APP_DIR="$(sudo /usr/local/sbin/san-wa-deploy app-dir)"
docker run -d --rm --name pg-restore-check -e POSTGRES_USER=san_wa -e POSTGRES_PASSWORD=tmp -e POSTGRES_DB=san_whatsapp_api postgres:16-alpine
docker exec -i pg-restore-check pg_restore -U san_wa -d san_whatsapp_api --clean --if-exists < "${APP_DIR}/backups/postgres/DERNIER_FICHIER.dump"
docker rm -f pg-restore-check
```

Pour une procédure de restauration complète en production, voir [docs/RUNBOOKS.md](./docs/RUNBOOKS.md).

### Rollback Atomique sous 30 s

En cas de régression après une mise en ligne, le wrapper rebascule `<APP_DIR>/current` sur la release N-1 et redémarre les images déjà construites (5 dernières conservées) :

```bash
./infra/scripts/deploy-vps.sh rollback
# Ou cibler une release précise :
./infra/scripts/deploy-vps.sh rollback 20261209_155458_abc1234
```

> Le rollback ne annule pas les migrations PostgreSQL : elles doivent rester rétro-compatibles. Pour une migration destructive, utilisez la procédure de restauration de [docs/RUNBOOKS.md](./docs/RUNBOOKS.md).

### Gestion Circuit Breaker `timelock_463` & Bascule Driver (`WA_DRIVER`)

- **En cas d'erreur WhatsApp `463` :** La session passe automatiquement en `timelock_463`, sa file BullMQ est mise en pause et la génération de liens QR est bloquée jusqu'à l'échéance de sécurité pour éviter un bannissement permanent. Consultez le Dashboard (`/sessions`) et n'autorisez la reprise qu'après expiration du délai.
- **Basculer de moteur WhatsApp (`waha_gows` → `baileys` ou `meta_cloud`) en `< 30 s` :** Éditez `WA_DRIVER` dans `<APP_DIR>/shared/.env` puis exécutez `./infra/scripts/deploy-vps.sh restart` (ou `sudo /usr/local/sbin/san-wa-deploy restart` sur le VPS — recrée les conteneurs avec le nouvel environnement sans rebuild). Les applications, clés, quotas et flows JSONB restent inchangés.

### Passer à plusieurs numéros WhatsApp (WAHA Plus)

Si vous souhaitez connecter **2 à 20 numéros WhatsApp différents** en parallèle sur le même serveur (avec toujours autant d'apps par numéro) :
1. Remplacez `WAHA_IMAGE=devlikeapro/waha:gows` par votre image/licence `WAHA Plus` dans `<APP_DIR>/shared/.env`.
2. Exécutez `sudo /usr/local/sbin/san-wa-deploy boot` (télécharge l'image et recrée les conteneurs concernés).
3. Créez de nouvelles sessions dans `/sessions` (laissez l'identifiant WAHA vide pour génération automatique) et attribuez-leur des proxies sticky résidentiels distincts.

---

## Développement Local & Quality Gates

Trois parcours autonomes permettent de démarrer le projet localement sans dépendre d'un serveur externe.

### Parcours A — Développement local avec Docker pour PostgreSQL, Redis et WAHA (recommandé)

Prérequis : **Node.js `22+`**, **`pnpm 10.34.9`** (`corepack enable`), **Docker Compose v2**.

```bash
# 1. Démarrer PostgreSQL 16 (dev + test), Redis 7 et WAHA GOWS sur 127.0.0.1
docker compose -f infra/docker-compose.dev.yml up -d

# 2. Installer les dépendances et copier l'environnement local (ports 5433, 6379, 3001)
pnpm install
cp .env.example .env

# 3. Appliquer les migrations Drizzle sur la base dev ET sur la base test
pnpm --filter @san/api db:migrate
DATABASE_URL=postgres://san_wa:san_wa_dev@127.0.0.1:5433/san_whatsapp_api_test pnpm --filter @san/api db:migrate

# 4. Créer l'administrateur initial et compiler les contrats partagés
pnpm --filter @san/api db:seed
pnpm --filter @san/contracts build

# 5. Lancer les 3 processus dans 3 terminaux séparés
pnpm --filter @san/api dev          # Fastify API sur http://localhost:3333
pnpm --filter @san/api dev:worker   # BullMQ Workers
pnpm --filter @san/dashboard dev    # Next.js 15 sur http://localhost:3000
```

### Parcours B — Stack complète en local via Docker (zéro installation Node/PostgreSQL/Redis)

Prérequis : **Docker Engine `24+`** & **Compose v2**.

```bash
# 1. Créer un .env local à partir du modèle production adapté à localhost
PG_PASS="$(openssl rand -hex 16)"
sed \
  -e "s|__POSTGRES_PASSWORD__|${PG_PASS}|g" \
  -e "s|__WAHA_API_KEY__|$(openssl rand -hex 16)|g" \
  -e "s|__WAHA_WEBHOOK_SECRET__|$(openssl rand -hex 32)|g" \
  -e "s|__ENCRYPTION_KEY__|$(openssl rand -hex 32)|g" \
  -e "s|https://__DOMAIN__|http://localhost:3000|g" \
  -e "s|__ADMIN_EMAIL__|admin@san-gateway.local|g" \
  -e "s|__ADMIN_PASSWORD__|ChangeMe123!Strong|g" \
  .env.production.example > .env

# 2. Construire et démarrer les 7 conteneurs (exposé uniquement sur 127.0.0.1:3000)
docker compose -f infra/docker-compose.yml up -d --build

# 3. Appliquer les migrations et créer l'admin dans le conteneur API
docker compose -f infra/docker-compose.yml run --rm --no-deps api node apps/api/dist/infrastructure/db/migrate.js
docker compose -f infra/docker-compose.yml run --rm --no-deps api node apps/api/dist/infrastructure/db/seed.js
```

Ouvrez ensuite `http://localhost:3000/login` (`admin@san-gateway.local` / `ChangeMe123!Strong`).

### Parcours C — Installation native PostgreSQL 16 & Redis 7 sans Docker

Prérequis : **Node.js `22+`**, **`pnpm 10.34.9`**, **PostgreSQL `16+`**, **Redis `7+`**.

<details>
<summary>Commandes d'installation Ubuntu/Debian, macOS et initialisation SQL</summary>

```bash
# Ubuntu / Debian
sudo apt-get update && sudo apt-get install -y postgresql redis-server
sudo systemctl enable --now postgresql redis-server

# macOS (Homebrew)
brew install postgresql@16 redis
brew services start postgresql@16 && brew services start redis
```

Option 1 — Créer l'utilisateur et les deux bases dans votre serveur PostgreSQL système (port `5432`) :

```sql
CREATE ROLE san_wa WITH LOGIN PASSWORD 'san_wa_dev';
CREATE DATABASE san_whatsapp_api OWNER san_wa;
CREATE DATABASE san_whatsapp_api_test OWNER san_wa;
```

Puis ajustez `5433` → `5432` dans `.env` (`DATABASE_URL` et `TEST_DATABASE_URL`), et exécutez `pnpm --filter @san/api db:migrate`, la migration de `TEST_DATABASE_URL` et `pnpm --filter @san/api db:seed`.

Option 2 — Cluster PostgreSQL utilisateur éphémère sur le port `5433` (sans modifier le serveur système, `psql`/`pg_ctl` auto-détectés) :

```bash
bash infra/scripts/local-pg.sh start
cp .env.example .env
pnpm --filter @san/api db:migrate
DATABASE_URL=postgres://san_wa:san_wa_dev@127.0.0.1:5433/san_whatsapp_api_test pnpm --filter @san/api db:migrate
pnpm --filter @san/api db:seed
```

</details>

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
