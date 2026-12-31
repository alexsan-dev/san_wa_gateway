<p align="center"><img src="https://raw.githubusercontent.com/alexsan-dev/san_wa_gateway/main/logos/logo_icon.svg" alt="Icône SAN WhatsApp Gateway" width="96" height="96" /></p>

<h1 align="center">SAN WhatsApp Gateway</h1>

<p align="center"><strong>Passerelle WhatsApp multi-applications, auto-hébergée et orientée production (<code>1 numéro WhatsApp -&gt; N applications</code>, files anti-ban et flux FSM hybrides)</strong></p>

<div align="center">

[![npm](https://img.shields.io/npm/v/%40alexsan-dev%2Fsan-wa-gateway.svg?color=CB3837)](https://www.npmjs.com/package/@alexsan-dev/san-wa-gateway)
[![Licence : MIT](https://img.shields.io/badge/License-MIT-0EA5E9.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933.svg)](./package.json)
[![CI](https://github.com/alexsan-dev/san_wa_gateway/actions/workflows/deploy.yml/badge.svg)](https://github.com/alexsan-dev/san_wa_gateway/actions/workflows/deploy.yml)
[![OpenAPI 3.1](https://img.shields.io/badge/OpenAPI-3.1%20Contract--First-6BA539.svg)](./packages/contracts/openapi.yaml)

</div>

> **Langue :** [English](README.md) | Français

**SAN WhatsApp Gateway** vous permet de connecter **un numéro WhatsApp** (ou plusieurs) et de le partager en toute sécurité entre **plusieurs applications web/mobiles indépendantes** (e-commerce, OTP, CRM, support). Chaque application dispose de sa propre clé `san_live_*`, de quotas par application/session, de webhooks entrants signés, de files FIFO anti-ban et de flux FSM hybrides par mots-clés. L'administration se fait via un tableau de bord web et une CLI serveur (`san-wa`).

---

## Démarrage rapide

> Serveur Linux (Ubuntu 22.04/24.04 ou Debian 12). Windows natif n'est pas pris en charge : utilisez WSL2 pour les prévisualisations `--dry-run`. Guide complet : [docs/INSTALL.md](./docs/INSTALL.md) (en anglais).

```bash
# [À exécuter sur le VPS en root / sudo]
sudo npx @alexsan-dev/san-wa-gateway
```

Un échec ? Chaque diagnostic `[ERR_*]` renvoie vers [docs/TROUBLESHOOTING.md](./docs/TROUBLESHOOTING.md) (en anglais).

---

## Table des matières

- [Dépannage (codes `[ERR_*]`)](./docs/TROUBLESHOOTING.md)
- [Nouveautés (`v0.2.0`)](#nouveautés-v020)
- [1. Installer sur votre serveur (5 minutes)](#1-installer-sur-votre-serveur-5-minutes)
- [2. Utiliser (tableau de bord, 2FA, appairage QR et API multi-applications)](#2-utiliser-tableau-de-bord-2fa-appairage-qr-et-api-multi-applications)
- [3. Maintenir (CLI `san-wa`, sauvegardes, retour arrière et mises à jour)](#3-maintenir-cli-san-wa-sauvegardes-retour-arrière-et-mises-à-jour)
- [Index de la documentation](#index-de-la-documentation)
- [Vue d'ensemble de l'architecture](#vue-densemble-de-larchitecture)
- [Développement et tests en local (optionnel)](#développement-et-tests-en-local-optionnel)
- [Open source, sécurité et contributions](#open-source-sécurité-et-contributions)
- [Avertissement légal WhatsApp / Meta](#avertissement-légal-whatsapp--meta)

---

## Nouveautés (`v0.2.0`)

- **Installation en une commande (`npx`) et installateur serveur (`./install.sh`) + CLI unifiée (`san-wa`) :** installation directe sur Ubuntu/Debian via `sudo npx @alexsan-dev/san-wa-gateway` ou `git clone` + `sudo ./install.sh` (Nginx autonome + Let's Encrypt, ou montage sous un vhost CloudPanel / Caddy / Traefik existant via `--vhost-user`), sans CI/CD.
- **PostgreSQL et Redis intégrés ou externes :** profils Docker autonomes (`bundled-postgres`, `bundled-redis`) ou connexion à des instances PostgreSQL 16+ / Redis 7+ externes via `--db-mode external` et `--redis-mode external`.
- **Conteneurs GHCR multi-architecture (`linux/amd64`, `linux/arm64`) :** les installations de production tirent par défaut les images `san-wa-api` et `san-wa-dashboard` depuis `ghcr.io` (option `--build-local` pour compiler sur place).
- **Durcissement de la sécurité administrateur (`/settings`) :** rotation du mot de passe, 2FA TOTP (RFC 6238) avec 8 codes de secours, inspection et révocation des sessions actives, récupération d'urgence via `sudo san-wa reset-password --disable-2fa`.
- **Interface en anglais par défaut + bascule FR et assistant de configuration :** bascule **EN / FR** en direct dans l'en-tête et sur la page de connexion, **liste de contrôle de mise en production** sur `/` et fenêtre **Nouveautés** intégrée.

---

## 1. Installer sur votre serveur (5 minutes)

> Toutes les étapes s'exécutent **directement sur votre serveur Linux (Ubuntu 22.04/24.04 ou Debian 12)** en `root` ou via `sudo`. Choisissez l'une des méthodes : **toutes les options de l'installateur fonctionnent de façon identique**.

### Méthode 1 — Installation rapide via `npx` *(Node.js >= 18 requis sur le serveur)*

```bash
# [À exécuter sur le VPS en root / sudo]
sudo npx @alexsan-dev/san-wa-gateway

# Si Node.js est géré via nvm / fnm, conservez le PATH pour sudo :
# sudo env "PATH=$PATH" npx @alexsan-dev/san-wa-gateway
```

### Méthode 2 — Installation directe via `git clone` et `./install.sh` *(Node.js non requis sur le serveur)*

```bash
# [À exécuter sur le VPS en root / sudo]
git clone https://github.com/alexsan-dev/san_wa_gateway.git /opt/san-wa-src
cd /opt/san-wa-src
sudo ./install.sh
```

> **Astuce :** sans options, les deux méthodes lancent le même assistant interactif (configuration de `/etc/san-wa/san-wa.conf`, de `<APP_DIR>/shared/.env` en `chmod 600` avec secrets aléatoires et mot de passe administrateur initial généré, de `/usr/local/sbin/san-wa`, du démarrage automatique `systemd`, des sauvegardes PostgreSQL quotidiennes à `03:15 UTC`, des conteneurs Docker, des migrations, de la création de l'administrateur initial et de `san-wa doctor`). Ajoutez `--build-local` pour compiler les images sur le serveur plutôt que de tirer les images GHCR, ou `--with-landing` pour activer la landing page publique optionnelle sur `/` (la console admin passe sur `/dashboard` ; désactivée par défaut pour ouvrir directement la connexion/console).

<details>
<summary>Exemples d'installation non interactive (identiques avec npx et ./install.sh)</summary>

**Option A — VPS neuf avec Nginx autonome + TLS Let's Encrypt + PostgreSQL/Redis intégrés :**

```bash
# [À exécuter sur le VPS en root / sudo]
# Remplacez `./install.sh` par `npx @alexsan-dev/san-wa-gateway` si vous utilisez la méthode 1
# Prérequis : l'enregistrement DNS A/AAAA de wa.example.com pointe vers ce serveur
sudo ./install.sh \
  --domain wa.example.com \
  --proxy-mode standalone \
  --tls-email admin@example.com \
  --db-mode bundled \
  --redis-mode bundled \
  --admin-email admin@example.com \
  --non-interactive
```

**Option B — Serveur mutualisé / utilisateur de vhost existant (CloudPanel, Caddy, Traefik) :**

```bash
# [À exécuter sur le VPS en root / sudo]
sudo npx @alexsan-dev/san-wa-gateway \
  --domain wa.example.com \
  --vhost-user <vhost-user> \
  --proxy-mode existing \
  --db-mode bundled \
  --redis-mode bundled \
  --admin-email admin@example.com \
  --non-interactive
```

Collez ensuite l'extrait affiché depuis [`./infra/proxy-templates/cloudpanel-vhost-snippet.conf`](./infra/proxy-templates/cloudpanel-vhost-snippet.conf) (ou [`Caddyfile`](./infra/proxy-templates/Caddyfile) / [`traefik-dynamic.yml`](./infra/proxy-templates/traefik-dynamic.yml)) dans votre reverse proxy HTTPS pointant vers `http://127.0.0.1:3000`.

**Option C — PostgreSQL 16+ et Redis 7+ externes / managés :**

```bash
# [À exécuter sur le VPS en root / sudo]
sudo ./install.sh \
  --domain wa.example.com \
  --proxy-mode standalone \
  --tls-email admin@example.com \
  --db-mode external \
  --database-url "postgresql://san_wa:<password>@db.example.com:5432/san_whatsapp_api?sslmode=require" \
  --redis-mode external \
  --redis-url "rediss://:<password>@redis.example.com:6379/2" \
  --non-interactive
```

</details>

Besoin de `--dry-run`, de chemins personnalisés ou du SQL de préparation d'une base externe ? Lisez [**docs/INSTALL.md**](./docs/INSTALL.md) et [**docs/EXTERNAL_SERVICES.md**](./docs/EXTERNAL_SERVICES.md).

---

## 2. Utiliser (tableau de bord, 2FA, appairage QR et API multi-applications)

### Étape 1 — Se connecter et sécuriser le compte administrateur (`/settings`)

1. Ouvrez `https://wa.example.com/login` et connectez-vous avec l'e-mail et le mot de passe temporaire affichés à la fin de `./install.sh` (également enregistrés dans `<APP_DIR>/shared/.env`).
2. Suivez la **liste de contrôle de mise en production** sur `/`, ou ouvrez directement **Sécurité (`/settings`)** :
   - **Changez votre mot de passe** (12 caractères minimum avec majuscule, minuscule, chiffre et symbole).
   - **Activez l'authentification à deux facteurs (TOTP RFC 6238) :** scannez le QR code, saisissez le code à 6 chiffres et **conservez hors ligne vos 8 codes de secours à usage unique**.
   - Consultez ou révoquez les sessions administrateur actives à tout moment.

### Étape 2 — Appairer votre numéro WhatsApp (`/sessions` -> `/pair#t=...`)

1. Ouvrez **Sessions WhatsApp** (`/sessions`), saisissez un libellé (ex. `Ligne principale`) et cliquez sur **+ Nouvelle session**.
2. Cliquez sur **QR Link** pour copier une URL signée de courte durée (`https://wa.example.com/pair#t=...`) ou ouvrez-la directement sur un téléphone/écran.
3. Scannez le QR code avec **WhatsApp -> Appareils connectés -> Connecter un appareil**. Le jeton n'existe que dans le fragment d'URL `#t=`, impose un verrou Redis mono-spectateur et s'autodétruit à la connexion.

### Étape 3 — Connecter plusieurs applications au même numéro WhatsApp

1. Ouvrez **Apps & Quotas** (`/apps`), créez **l'application A** (ex. `Service OTP`) et **l'application B** (ex. `Notifications de commandes`), copiez chaque clé `san_live_*` générée (affichée une seule fois) et configurez les quotas par application (`dailyLimit`, `monthlyLimit`, `perMinuteLimit`).
2. Envoyez des messages depuis plusieurs applications via le même `sessionId` : BullMQ impose `concurrency: 1` par session WhatsApp (jitter de `1.2s–3.5s`) pour protéger le compte :

```bash
# Application A : message OTP d'authentification
curl -X POST https://wa.example.com/api/v1/messages \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer san_live_app_a_secret" \
  -H "Idempotency-Key: 11111111-1111-4111-8111-111111111111" \
  -d '{
    "sessionId": "<SESSION_UUID>",
    "to": "+2250701020304",
    "payload": {
      "type": "text",
      "text": "Bonjour, votre code de vérification est 482910."
    }
  }'

# Application B : confirmation de commande via EXACTEMENT le même numéro WhatsApp (sessionId)
curl -X POST https://wa.example.com/api/v1/messages \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer san_live_app_b_secret" \
  -H "Idempotency-Key: 22222222-2222-4222-8222-222222222222" \
  -d '{
    "sessionId": "<SESSION_UUID>",
    "to": "+2250701020304",
    "payload": {
      "type": "text",
      "text": "Bonjour, votre commande n°8841 a été expédiée."
    }
  }'
```

- **Types de messages pris en charge :** `text`, `image`, `document`, `poll` (sondage WhatsApp natif), `reaction`.
- **Contrat OpenAPI 3.1 et webhooks entrants signés :** la spécification HTTP/SSE se trouve dans [`./packages/contracts/openapi.yaml`](./packages/contracts/openapi.yaml). Les réponses entrantes déclenchent les flux FSM versionnés de `/flows`, puis des webhooks HMAC-SHA256 signés (`X-WA-Signature-256`) sont envoyés aux applications concernées, avec relecture DLQ Redis (`/logs`).

---

## 3. Maintenir (CLI `san-wa`, sauvegardes, retour arrière et mises à jour)

Toutes les opérations de production passent par `/usr/local/sbin/san-wa` sur le serveur (`sudo san-wa <commande>`) :

```bash
# [À exécuter sur le VPS en root / sudo]
sudo san-wa status                  # Release active, conteneurs et /health
sudo san-wa doctor                  # Audit complet (permissions, DB SELECT 1, Redis noeviction, /health)
sudo san-wa logs api 150            # Journaux (api | worker | dashboard | waha | postgres | redis | proxy)
sudo san-wa restart api             # Recharge l'environnement et recrée un conteneur (ou tous)
sudo san-wa backup                  # pg_dump -Fc compressé + somme .sha256
sudo san-wa restore <dump-file>     # Restauration sûre + migrations Drizzle + redémarrage
sudo san-wa update                  # Sauvegarde auto -> dernière release -> migration -> healthcheck -> CLI auto-mise à jour
sudo san-wa check-update            # Vérifie les nouvelles versions sur GitHub Releases
sudo san-wa rollback                # Retour à la release précédente (< 30 secondes)
sudo san-wa reset-password --email admin@example.com --disable-2fa  # Récupération d'urgence
sudo san-wa whats-new               # Version installée et nouveautés
sudo san-wa mount-vhost --vhost-user <user> --domain <fqdn> --app-dir <path>
sudo san-wa unmount-vhost           # Détache proprement le vhost sans supprimer les fichiers
```

> **Mettre à jour une installation existante ?** Relancez `sudo npx @alexsan-dev/san-wa-gateway@latest` (l'assistant détecte votre installation et la dernière release) ou `sudo npx @alexsan-dev/san-wa-gateway@latest --upgrade`.

Manuel d'exploitation et procédures de crise (`#01` à `#08`) : [**docs/OPERATIONS.md**](./docs/OPERATIONS.md) et [**docs/RUNBOOKS.md**](./docs/RUNBOOKS.md) (en anglais).

---

## Index de la documentation

Les guides détaillés sont rédigés en anglais.

| Guide | Public | Objet |
| :--- | :--- | :--- |
| [**docs/INSTALL.md**](./docs/INSTALL.md) | Administrateurs | Installation serveur, vhosts CloudPanel/Caddy/Traefik, options et variables d'environnement |
| [**docs/EXTERNAL_SERVICES.md**](./docs/EXTERNAL_SERVICES.md) | Infrastructure / DBA | PostgreSQL 16+ et Redis 7+ externes (`noeviction`), TLS, pare-feu |
| [**docs/OPERATIONS.md**](./docs/OPERATIONS.md) | Opérateurs | Commandes `san-wa`, mises à jour, changement de pilote (`WA_DRIVER`) |
| [**docs/RUNBOOKS.md**](./docs/RUNBOOKS.md) | Astreinte | Procédures de crise (retour arrière, restauration, diagnostic) |
| [**docs/TROUBLESHOOTING.md**](./docs/TROUBLESHOOTING.md) | Tous | Correctifs pour chaque code `[ERR_*]` de l'installateur, de la CLI, de l'API et de la CI |
| [**docs/INFRA.md**](./docs/INFRA.md) | Architectes / Sécurité | Topologie des conteneurs, réseaux, limites mémoire |
| [**docs/CICD_OPTIONAL.md**](./docs/CICD_OPTIONAL.md) | Automatisation *(optionnel)* | SSH, provisionnement, GitHub Actions |
| [**docs/DEVELOPMENT.md**](./docs/DEVELOPMENT.md) | Contributeurs *(optionnel)* | Pile de développement locale, workflow OpenAPI contract-first, Bruno et Playwright |

---

## Vue d'ensemble de l'architecture

- **Moteur WhatsApp réversible (`WhatsAppProviderPort`) :** piloté par `WA_DRIVER` (`waha_gows` est actif et prêt pour la production ; `baileys` et `meta_cloud` sont volontairement désactivés en fail-closed comme jalons bêta/feuille de route) derrière un port dans [`./apps/api/src/domain/ports/whatsapp-provider.port.ts`](./apps/api/src/domain/ports/whatsapp-provider.port.ts).
- **Moteur d'envoi anti-ban :** workers BullMQ en **`concurrency: 1` par session WhatsApp**, cadence avec jitter humain (`1200–3500ms`), idempotence distribuée Redis Lua (`24h`) et coupe-circuit automatique sur l'erreur `463` (`timelock_463`).
- **Isolation réseau à deux couches :** `postgres`, `redis` et `waha` n'exposent jamais de port hôte ; le conteneur Nginx interne n'écoute que sur `127.0.0.1:${PROXY_BIND_PORT:-3000}` et bloque `/internal/*` avec `HTTP 403`.

---

## Développement et tests en local (optionnel)

Pour les contributeurs travaillant sur des fonctionnalités ou des forks sur un poste local :

```bash
# [À exécuter sur le poste local]
docker compose -f infra/docker-compose.dev.yml up -d
pnpm install
cp .env.example .env
pnpm --filter @san/api db:migrate
DATABASE_URL=postgres://san_wa:san_wa_dev@127.0.0.1:5433/san_whatsapp_api_test pnpm --filter @san/api db:migrate
pnpm --filter @san/api db:seed
pnpm -r build && pnpm -r lint && pnpm -r typecheck && pnpm run fitness && pnpm -r test
```

Voir [**docs/DEVELOPMENT.md**](./docs/DEVELOPMENT.md) pour les instructions complètes, y compris Bruno (`run-bruno-local.mjs`) et les suites Playwright E2E.

---

## Open source, sécurité et contributions

- **Licence :** [MIT](./LICENSE)
- **Contribuer :** [CONTRIBUTING.md](./CONTRIBUTING.md)
- **Sécurité et divulgation de vulnérabilités :** [SECURITY.md](./SECURITY.md)
- **Contrat pour les contributeurs IA :** [AGENTS.md](./AGENTS.md)
- **Historique des versions :** [CHANGELOG.md](./CHANGELOG.md)

---

## Avertissement légal WhatsApp / Meta

Ce projet est une passerelle open source indépendante, **non affiliée, non associée, non autorisée, non approuvée et sans lien officiel avec WhatsApp LLC ou Meta Platforms, Inc.** WhatsApp est une marque déposée de Meta Platforms, Inc.

- L'exploitation de pilotes WhatsApp Web non officiels (`waha_gows`, `baileys`) se fait **à vos propres risques** et doit respecter les conditions d'utilisation de WhatsApp et les lois applicables sur la vie privée et l'anti-spam (RGPD, consentement explicite).
- Pour les usages commerciaux exigeant la conformité Meta Cloud officielle, suivez la feuille de route pour le futur pilote `meta_cloud` derrière [`WhatsAppProviderPort`](./apps/api/src/domain/ports/whatsapp-provider.port.ts) (actuellement désactivé en fail-closed avec `501 DRIVER_NOT_IMPLEMENTED`).
