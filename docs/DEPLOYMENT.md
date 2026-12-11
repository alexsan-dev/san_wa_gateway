# GUIDE DE DÉPLOIEMENT VPS — DE ZÉRO À PRODUCTION

> **Public :** auto-hébergeurs, agences et développeurs.  
> **Cible :** VPS Ubuntu/Debian vierge, Docker Compose, domaine HTTPS.  
> **Principe :** le dépôt est auto-suffisant. PostgreSQL, Redis, WAHA, l'API et le dashboard sont des conteneurs Docker ; aucun serveur PostgreSQL/Redis ne doit être installé sur l'hôte.

Ce guide remplace les instructions historiques qui supposaient le wrapper `/usr/local/sbin/san-wa-deploy` déjà installé. Le wrapper, le service systemd, le cron de sauvegarde et le vhost Nginx sont désormais **livrés dans le dépôt** et installés par un provisionneur idempotent.

## 0. Réparation express (VPS déjà utilisé)

Si votre CI échoue avec `release courante introuvable dans ` ou `SAN_WA_APP_DIR est vide`, l'ancien wrapper est installé sans configuration. Depuis la racine du dépôt à jour :

```bash
# 1. Clé dédiée au compte de déploiement (si vous n'en avez pas déjà une)
ssh-keygen -t ed25519 -C "san-wa-deploy" -f ~/.ssh/san_wa_deploy

# 2. Réinstalle le wrapper, la configuration, systemd, les backups et Nginx/TLS.
#    Les secrets et volumes existants sont conservés (détection automatique).
./infra/scripts/provision-vps.sh \
  --host your-vps.example.com \
  --domain wa.example.com \
  --deploy-user <deploy-user> \
  --deploy-key ~/.ssh/san_wa_deploy \
  --admin-email admin@example.com \
  --install-docker \
  --tls-email admin@example.com

# 3. Vérifie que la CI peut lire le chemin applicatif
ssh <deploy-user>@your-vps.example.com "sudo -n /usr/local/sbin/san-wa-deploy app-dir"
ssh <deploy-user>@your-vps.example.com "sudo -n /usr/local/sbin/san-wa-deploy doctor"

# 4. Configure les secrets GitHub puis pousse le commit qui contient ce correctif
./infra/scripts/setup-gh-secrets.sh \
  --host your-vps.example.com --user <deploy-user> \
  --domain wa.example.com --key ~/.ssh/san_wa_deploy

# 5. Déploie (ou laisse la CI le faire) et crée l'admin
./infra/scripts/deploy-vps.sh deploy
./infra/scripts/deploy-vps.sh seed
```

> Le provisionneur est idempotent : relancez-le sans crainte après une mise à jour du dépôt. Il ne supprime ni les releases, ni `shared/.env`, ni les volumes Docker.

---

## 1. Ce que vous allez obtenir

| Composant | Emplacement | Rôle |
| :--- | :--- | :--- |
| Code des releases | `<APP_DIR>/releases/<RELEASE_ID>/` | Sources immuables, 5 dernières conservées |
| Release active | `<APP_DIR>/current` (lien symbolique) | Bascule atomique |
| Secrets | `<APP_DIR>/shared/.env` (`chmod 600`) | Persistants entre les releases |
| PostgreSQL | Conteneur `postgres` + volume Docker | Données ACID, réseau Docker interne |
| Redis | Conteneur `redis` + volume Docker | Files BullMQ, verrous, idempotence |
| WAHA | Conteneur `waha` + volume Docker | Sessions WhatsApp |
| API / worker / dashboard / proxy | Conteneurs Docker | Réseau interne + loopback `127.0.0.1:3000` |
| Wrapper root | `/usr/local/sbin/san-wa-deploy` (`root:root 0750`) | `up`, `boot`, `stop`, `restart`, `rollback`, `status`, `logs`, `backup`, `seed`, `doctor` |
| Configuration wrapper | `/etc/san-wa/gateway.conf` (`root:root 0640`) | `APP_DIR`, domaine, rétentions |
| Service systemd | `/etc/systemd/system/san-wa.service` | Redémarrage automatique de la stack au boot |
| Sauvegardes | `<APP_DIR>/backups/postgres/*.dump` | `pg_dump -Fc` quotidien à 03:15 UTC |
| Vhost Nginx (optionnel) | `/etc/nginx/sites-available/<domaine>.conf` | Reverse proxy TLS vers `127.0.0.1:3000` |

`<APP_DIR>` vaut par défaut `/home/<deploy-user>`. Sur un panneau type CloudPanel, utilisez `--app-dir /home/<deploy-user>/htdocs/<domaine>` (voir § 5).

### 1.1 Fonctionnement de PostgreSQL 16 et Redis 7 en production

- **Aucune installation hôte :** `postgres` (`postgres:16-alpine`, limite mémoire `512m`) et `redis` (`redis:7-alpine`, limite mémoire `256m`) tournent en conteneurs Docker isolés sur le réseau interne `internal`, sans port exposé sur Internet.
- **Configuration Redis 7 pour BullMQ :** le conteneur démarre avec `--appendonly yes --maxmemory 192mb --maxmemory-policy noeviction`. La politique `noeviction` est obligatoire pour éviter que Redis n'évince silencieusement les files d'attente BullMQ, verrous d'idempotence et verrous QR mono-spectateur ; la base logique utilisée est `/2` (`REDIS_URL=redis://redis:6379/2`), persistée dans le volume Docker `redis_data`.
- **Configuration PostgreSQL 16 & variables lues depuis `<APP_DIR>/shared/.env` :**
  - `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` (initialisent le rôle/base lors de la création de `pg_data` et sont utilisés par `san-wa-deploy backup`),
  - `DATABASE_URL` (`postgres://<user>:<password>@postgres:5432/<db>`) utilisé par Drizzle ORM (API, worker, migrations, seed).
- **Persistance & migrations automatiques :** les données survivent aux changements de release grâce aux volumes nommés Docker (`pg_data`, `redis_data`, `waha_sessions`) sous le projet `san-whatsapp-gateway`. À chaque déploiement (`san-wa-deploy up`), le wrapper attend `pg_isready`, exécute les migrations Drizzle (`apps/api/dist/infrastructure/db/migrate.js`), puis démarre les services. Les sauvegardes quotidiennes (`pg_dump -Fc`) tournent à `03:15` UTC via `/etc/cron.d/san-wa-backup`.
- **Inspection rapide sur le VPS :**
  ```bash
  docker exec san-whatsapp-gateway-postgres-1 sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
  docker exec san-whatsapp-gateway-redis-1 redis-cli ping
  docker exec san-whatsapp-gateway-redis-1 redis-cli -n 2 CONFIG GET maxmemory-policy
  ```

> **Mot de passe PostgreSQL & volume existant :** `POSTGRES_PASSWORD` n'est utilisé pour initialiser le rôle PostgreSQL qu'à la **toute première création** du volume `pg_data`. Si un volume `pg_data` existe déjà et que vous modifiez `POSTGRES_PASSWORD` dans `shared/.env` (ou via `--reset-env`), vous devez soit aligner le mot de passe SQL (`ALTER USER ... WITH PASSWORD '...'`), soit supprimer/recréer une base vide.

---

## 2. Prérequis

- VPS **Ubuntu 22.04/24.04 LTS** ou Debian 12, `4 Go RAM` recommandés (`2 Go` + swap possible), `20 Go` de disque libre.
- Accès SSH **root** (ou un compte avec `sudo` sans mot de passe) pour le provisionnement initial.
- Un domaine dont vous contrôlez le DNS.
- Les ports **80** et **443** ouverts dans le pare-feu du fournisseur.
- Docker Engine `24+` et le plugin Compose v2 (le provisionneur peut les installer avec `--install-docker`).
- Depuis votre poste : `ssh`, `scp`/`tar`, `rsync` (déploiement manuel), `openssl`, `gh` (optionnel, pour les secrets GitHub).

> **RAM :** les `mem_limit` de la stack totalisent environ `3,5 Go`. Sur un VPS à `2 Go`, ajoutez un fichier d'échange (`swap`) avant le premier déploiement, sinon les builds Docker peuvent être tués par l'OOM killer.

---

## 3. Étape 1 — DNS

Créez un enregistrement **A** :

```text
wa.example.com  ->  <YOUR_VPS_IP>
```

Vérifiez la propagation avant TLS :

```bash
dig +short wa.example.com
```

---

## 4. Étape 2 — Clé SSH de déploiement

Le compte de déploiement ne doit **pas** être `root`. Générez une clé dédiée :

```bash
ssh-keygen -t ed25519 -C "san-wa-deploy" -f ~/.ssh/san_wa_deploy
```

Le provisionneur installe `~/.ssh/san_wa_deploy.pub` dans `authorized_keys` du compte de déploiement. La **clé privée** restera sur votre poste (et sera injectée dans GitHub Actions par `setup-gh-secrets.sh`).

---

## 5. Étape 3 — Provisionner le VPS

### 5.1 VPS standard (Nginx + Let's Encrypt installés par le dépôt)

```bash
./infra/scripts/provision-vps.sh \
  --host your-vps.example.com \
  --domain wa.example.com \
  --deploy-user san-wa \
  --deploy-key ~/.ssh/san_wa_deploy \
  --admin-email admin@example.com \
  --install-docker \
  --tls-email admin@example.com
```

- `--root-key ~/.ssh/root_key` si votre accès root n'utilise pas l'agent SSH par défaut.
- `--dry-run` affiche le plan, les chemins et les secrets **masqués**, sans contacter le VPS.
- L'option `--tls-email` déclenche Certbot ; le DNS doit déjà pointer vers le VPS.
- Sans `--tls-email`, le vhost HTTP est installé mais TLS reste à faire (§ 7).

> **Installation existante / ancien wrapper cassé :** si `shared/.env` existe déjà dans le home du compte de déploiement, dans `htdocs/<domaine>` (CloudPanel) ou dans un autre sous-répertoire, le provisionneur le **détecte automatiquement** et utilise son répertoire parent comme `<APP_DIR>`. Priorité : `htdocs/<domaine>`, puis le home, puis un sous-répertoire unique. Si plusieurs sous-répertoires non prioritaires contiennent des secrets, le script s'arrête et demande `--app-dir`. Pour repartir de secrets neufs sur une base **vide**, ajoutez `--reset-env` (l'ancien fichier est sauvegardé en `.bak`).

### 5.2 Serveur avec panneau (CloudPanel, cPanel, Plesk…)

Le panneau gère déjà Nginx et TLS. Demandez-lui de créer un site pour `wa.example.com`, puis :

```bash
./infra/scripts/provision-vps.sh \
  --host your-vps.example.com \
  --domain wa.example.com \
  --deploy-user san-wa \
  --deploy-key ~/.ssh/san_wa_deploy \
  --admin-email admin@example.com \
  --app-dir /home/<deploy-user>/htdocs/wa.example.com \
  --skip-nginx \
  --install-docker
```

Dans le panneau, configurez un **reverse proxy** vers `http://127.0.0.1:3000` et activez TLS. Le wrapper lira automatiquement `<APP_DIR>` pour les déploiements suivants ; aucun secret GitHub supplémentaire n'est nécessaire.

Assurez-vous que votre vhost panneau applique bien ces directives Nginx critiques (blocage webhook interne + SSE sans buffering + protection `/pair`) :

```nginx
  location ^~ /internal/ {
    return 403;
  }

  location ~ ^/api/v1/(pairing/stream|events/stream)$ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
    proxy_hide_header Referrer-Policy;
    add_header Referrer-Policy "no-referrer" always;
    add_header Cache-Control "no-store, no-cache, must-revalidate" always;
  }

  location /pair {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_hide_header Referrer-Policy;
    add_header Referrer-Policy "no-referrer" always;
    add_header Cache-Control "no-store, no-cache, must-revalidate" always;
  }

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
```

### 5.3 Ce que fait le provisionneur

1. Vérifie/installe Docker + Compose (si `--install-docker`), `curl`, `sudo`, Nginx et Certbot si nécessaire.
2. Crée le compte de déploiement s'il n'existe pas et installe sa clé publique.
3. Crée `<APP_DIR>/{releases,shared,backups/postgres}` avec les bons propriétaires et permissions.
4. Détecte un `shared/.env` existant (home, `htdocs/<domaine>` ou sous-répertoire unique) et le conserve ; sinon génère `<APP_DIR>/shared/.env` avec des secrets aléatoires. `--reset-env` remplace le fichier après sauvegarde `.bak`.
5. Installe `/usr/local/sbin/san-wa-deploy`, `/etc/san-wa/gateway.conf`, l'unité systemd et le cron de sauvegarde.
6. Ajoute une règle sudoers **restreinte au wrapper** (`NOPASSWD`) pour le compte de déploiement.
7. Installe le vhost Nginx et émet le certificat TLS (sauf `--skip-nginx`).
8. Active `san-wa.service` au démarrage (sans démarrer la stack tant qu'aucune release n'existe).

> Le script est **idempotent** : vous pouvez le relancer après une mise à jour du dépôt pour réinstaller le wrapper ou corriger Nginx sans écraser `shared/.env` ni les releases.

> **Migration d'une installation existante :** le provisionneur détecte automatiquement `shared/.env` dans le home du compte deploy, `htdocs/<domaine>` ou un sous-répertoire unique, et conserve les secrets. Si plusieurs emplacements existent, choisissez explicitement avec `--app-dir`. Le provisionneur ne fusionne jamais deux fichiers de secrets. Si l'accès root SSH est désactivé, exécutez le bootstrap directement sur le serveur via la console ou un compte disposant de `sudo` complet (§ 5.4).

### 5.4 Alternative : Bootstrap direct sur le VPS (sans SSH root distant)

Si l'accès SSH `root` distant est fermé mais que vous disposez d'un terminal sur le VPS avec `sudo`, `bootstrap-vps.sh` est autonome et génère automatiquement `shared/.env` à partir de `.env.production.example` s'il n'existe pas encore :

```bash
git clone https://github.com/alexsan-dev/san_whatsapp_api.git /tmp/san_wa_setup
cd /tmp/san_wa_setup

sudo ./infra/vps/bootstrap-vps.sh \
  --deploy-user san-wa \
  --domain wa.example.com \
  --admin-email admin@example.com \
  --install-docker \
  --tls-email admin@example.com
```

Si vous souhaitez aussi installer la clé SSH publique du compte de déploiement, passez `--deploy-pubkey /chemin/vers/deploy_key.pub`. Supprimez ensuite `/tmp/san_wa_setup` si vous déployez via releases CI.

---

## 6. Étape 4 — Vérifier la configuration et les secrets de production

```bash
ssh <deploy-user>@your-vps.example.com \
  "sudo grep -E '^(NODE_ENV|DATABASE_URL|DASHBOARD_URL|NEXT_PUBLIC_API_URL|WA_DRIVER|ADMIN_SEED_EMAIL)=' <APP_DIR>/shared/.env"
```

Le fichier `shared/.env` doit être `600` et appartenir au compte de déploiement :

```bash
./infra/scripts/deploy-vps.sh doctor
# ou, sur le VPS :
sudo /usr/local/sbin/san-wa-deploy app-dir
ls -l "<APP_DIR>/shared/.env"
```

### Référence complète des variables de production (`shared/.env`)

Toutes les clés du modèle [`.env.production.example`](../.env.production.example) et les options runtime supportées par l'API :

| Variable | Format / Valeur attendue | Génération / Défaut | Application après modification |
| :--- | :--- | :--- | :--- |
| `POSTGRES_USER` | Identifiant rôle PG | `san_wa` | `ALTER USER` / recréation volume + `restart` |
| `POSTGRES_PASSWORD` | Chaîne aléatoire forte | `openssl rand -hex 24` | `ALTER USER` (si volume existant) + `restart` |
| `POSTGRES_DB` | Nom base PostgreSQL | `san_whatsapp_api` | Volume vierge ou migration + `restart` |
| `DATABASE_URL` | URI `postgres://user:pass@postgres:5432/db` | Construit avec `POSTGRES_PASSWORD` | `san-wa-deploy restart` (`api` & `worker`) |
| `REDIS_URL` | URI `redis://redis:6379/2` | `redis://redis:6379/2` | `san-wa-deploy restart` (`api` & `worker`) |
| `NODE_ENV` | `development \| test \| production` | `production` | `san-wa-deploy restart` |
| `API_PORT` | Port HTTP interne (`1–65535`) | `3333` | `san-wa-deploy restart api` |
| `API_HOST` | Interface écoute Fastify | `0.0.0.0` | `san-wa-deploy restart api` |
| `DASHBOARD_URL` | URL HTTPS publique (CORS + origine) | `https://<domaine>` | `san-wa-deploy restart api` |
| `API_PUBLIC_URL` | URL HTTPS publique de l'API | `https://<domaine>` | `san-wa-deploy restart api` |
| `NEXT_PUBLIC_API_URL` | URL HTTPS publique pour Next.js (inlinée) | `https://<domaine>` | **Redéploiement complet (`deploy` / `up`)** requis |
| `PROXY_BIND_ADDR` | IP loopback d'écoute Nginx conteneur | `127.0.0.1` | `san-wa-deploy restart proxy` |
| `PROXY_BIND_PORT` | Port loopback hôte du conteneur `proxy` | `3000` | `san-wa-deploy restart proxy` (+ vhost hôte) |
| `WA_DRIVER` | `waha_gows \| baileys \| meta_cloud` | `waha_gows` | `san-wa-deploy restart` (`api` & `worker`) |
| `WAHA_IMAGE` | Tag image Docker WAHA (`gows` ou Plus) | `devlikeapro/waha:gows` | `san-wa-deploy boot` (ou `restart waha` après pull) |
| `WAHA_BASE_URL` | URL interne Docker sidecar WAHA | `http://waha:3000` | `san-wa-deploy restart` (`api` & `worker`) |
| `WAHA_API_KEY` | Secret API sidecar WAHA | `openssl rand -hex 24` | `san-wa-deploy restart` (`waha`, `api`, `worker`) |
| `WAHA_WEBHOOK_SECRET` | Secret HMAC (`>= 16` car.) | `openssl rand -hex 32` | `san-wa-deploy restart` (`waha`, `api`) |
| `ENCRYPTION_KEY` | Clé AES-256-GCM (`64` hex = 32 octets) | `openssl rand -hex 32` | Critique — ne pas rotater sans re-chiffrer les secrets DB |
| `ADMIN_SEED_EMAIL` | E-mail superadmin initial | `admin@<domaine>` (ou `--admin-email`) | Relancer `san-wa-deploy seed` si absent |
| `ADMIN_SEED_PASSWORD` | Mot de passe initial (`>= 8` car.) | 24 car. alphanum. (ou `--admin-password`) | Utilisé uniquement à la création (`seed`) ; changer ensuite dans l'UI |
| `WEBHOOK_MAX_ATTEMPTS` | Optionnel — tentatives Outbox/DLQ (`1–20`) | `5` (défaut code) | `san-wa-deploy restart worker` |

> **Ne commitez jamais `shared/.env`.** Le dépôt ne contient que `.env.example` (développement local) et `.env.production.example` (modèle à placeholders, rendu par le provisionneur ou `bootstrap-vps.sh`).

> **Changer de domaine :** mettez à jour `DASHBOARD_URL`, `API_PUBLIC_URL` et `NEXT_PUBLIC_API_URL` dans `shared/.env`, puis redéployez (`deploy` / `san-wa-deploy up`). `NEXT_PUBLIC_API_URL` est **inlinée au build** du dashboard : un simple `restart` ne suffit pas.

---

## 7. Étape 5 — TLS (si non fait par le provisionneur)

```bash
ssh root@your-vps.example.com
apt-get update && apt-get install -y certbot python3-certbot-nginx
certbot --nginx -d wa.example.com --redirect --agree-tos -m admin@example.com
```

Vérifiez :

```bash
curl -fsS https://wa.example.com/health
```

En cas d'échec : le DNS doit pointer vers le VPS, les ports 80/443 doivent être ouverts, et le vhost doit proxifier vers `127.0.0.1:3000`.

---

## 8. Étape 6 — Secrets GitHub Actions

```bash
./infra/scripts/setup-gh-secrets.sh \
  --host your-vps.example.com \
  --user san-wa \
  --domain wa.example.com \
  --key ~/.ssh/san_wa_deploy
```

| Secret | Valeur |
| :--- | :--- |
| `VPS_HOST` | `your-vps.example.com` |
| `VPS_USER` | `san-wa` |
| `VPS_PORT` | `22` (optionnel) |
| `VPS_DOMAIN` | `wa.example.com` |
| `VPS_SSH_KEY` | Contenu de `~/.ssh/san_wa_deploy` |

Le workflow lit `<APP_DIR>` directement depuis le wrapper (`san-wa-deploy app-dir`) : il n'y a **pas** de secret de chemin à maintenir, même avec CloudPanel.

---

## 9. Étape 7 — Premier déploiement

### 9.1 Via GitHub Actions

Un `push` sur `main` déclenche :

1. `quality_gate` : build, lint, typecheck, fitness, migrations et tests.
2. `deploy_vps` : vérifie les secrets, lit `<APP_DIR>`, transfère `git archive`, extrait la release, appelle le wrapper, puis valide `https://<domaine>/health`.

> `git archive` ne contient que les fichiers **commités**. Un fichier local modifié mais non poussé ne sera pas déployé.

### 9.2 En manuel

```bash
VPS_HOST=your-vps.example.com \
VPS_USER=san-wa \
VPS_DOMAIN=wa.example.com \
./infra/scripts/deploy-vps.sh deploy
```

Le wrapper :

1. résout `<APP_DIR>` et la release cible ;
2. construit les images Docker **taguées avec l'identifiant de release** ;
3. démarre PostgreSQL/Redis et applique les migrations Drizzle ;
4. démarre les 7 conteneurs ;
5. attend `http://127.0.0.1:3000/health` ;
6. bascule `<APP_DIR>/current` ;
7. conserve les 5 dernières releases et supprime les images associées aux plus anciennes.

### 9.3 Créer l'admin initial

Le seed est **idempotent** et volontairement séparé du déploiement (pour ne pas recréer un admin supprimé) :

```bash
./infra/scripts/deploy-vps.sh seed
# ou :
ssh <deploy-user>@your-vps.example.com "sudo /usr/local/sbin/san-wa-deploy seed"
```

Utilisez `ADMIN_SEED_EMAIL` / `ADMIN_SEED_PASSWORD` de `shared/.env`, puis changez le mot de passe après la première connexion.

### 9.4 Vérifications finales

```bash
./infra/scripts/deploy-vps.sh status
./infra/scripts/deploy-vps.sh doctor
curl -fsS https://wa.example.com/health
```

Ouvrez `https://wa.example.com/login`, connectez-vous, puis créez votre première session WhatsApp dans `/sessions`.

---

## 10. Exploitation quotidienne

```bash
# État de la stack, release active, healthcheck
./infra/scripts/deploy-vps.sh status

# Logs (api | worker | dashboard | waha | postgres | redis | proxy)
./infra/scripts/deploy-vps.sh logs api 200
./infra/scripts/deploy-vps.sh logs waha 100

# Redémarrer un service ciblé ou toute la stack (sans rebuild, recharge .env)
./infra/scripts/deploy-vps.sh restart api
./infra/scripts/deploy-vps.sh restart

# Sauvegarde PostgreSQL immédiate + checksum
./infra/scripts/deploy-vps.sh backup

# Rollback vers la release précédente (ou explicite)
./infra/scripts/deploy-vps.sh rollback
./infra/scripts/deploy-vps.sh rollback 20261209_155458_abc1234

# Diagnostic complet (wrapper, config, sudoers, cron, disque, PG, Redis, HTTP)
./infra/scripts/deploy-vps.sh doctor
```

Directement sur le VPS :

```bash
sudo /usr/local/sbin/san-wa-deploy status
sudo /usr/local/sbin/san-wa-deploy logs api 200
sudo /usr/local/sbin/san-wa-deploy restart api   # redémarre un service ciblé
sudo /usr/local/sbin/san-wa-deploy restart       # redémarre toute la stack
sudo /usr/local/sbin/san-wa-deploy backup
sudo /usr/local/sbin/san-wa-deploy boot          # démarre la release courante
sudo /usr/local/sbin/san-wa-deploy stop          # arrête sans supprimer les volumes
```

> **Rollback et migrations :** le rollback rebascule le code et les images, **pas** le schéma PostgreSQL. Les migrations doivent rester rétro-compatibles ; une migration destructive nécessite une procédure de restauration dédiée (voir `docs/RUNBOOKS.md`).

### 10.1 Audit, Diagnostic (Logs, PG/Redis, Système) & Redémarrage / Réinstallation des Services

#### 1. Collecte des logs (applicatifs & hôte)

```bash
# Logs des conteneurs applicatifs (api | worker | dashboard | waha | postgres | redis | proxy)
./infra/scripts/deploy-vps.sh logs api 200
./infra/scripts/deploy-vps.sh logs worker 200
./infra/scripts/deploy-vps.sh logs waha 200

# Logs système sur le VPS (systemd, cron de sauvegarde, reverse proxy Nginx hôte)
sudo journalctl -u san-wa.service -n 100 --no-pager
sudo tail -n 100 /var/log/san-wa-backup.log
sudo tail -n 100 /var/log/nginx/error.log
```

#### 2. Audit de santé système, PostgreSQL & Redis

```bash
# Diagnostic automatisé du wrapper (permissions, config, sudoers, cron, disque, PG, Redis, /health)
./infra/scripts/deploy-vps.sh doctor
./infra/scripts/deploy-vps.sh status

# Audit ressources CPU/RAM, disque et services hôtes (en root/sudo sur le VPS)
docker stats --no-stream
df -h && docker system df
systemctl status docker nginx san-wa.service --no-pager

# Audit PostgreSQL (migrations Drizzle appliquées & état des sessions WhatsApp)
docker exec san-whatsapp-gateway-postgres-1 sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at;"'
docker exec san-whatsapp-gateway-postgres-1 sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, name, provider_session_name, status FROM wa_sessions;"'

# Audit Redis BullMQ (vérifier maxmemory_policy = noeviction et volumétrie DB /2)
docker exec san-whatsapp-gateway-redis-1 redis-cli INFO memory | grep -E 'used_memory_human|maxmemory_human|maxmemory_policy'
docker exec san-whatsapp-gateway-redis-1 redis-cli -n 2 DBSIZE
```

#### 3. Redémarrage ciblé ou complet des services

```bash
# Redémarrer un seul conteneur (sans rebuild, recharge shared/.env)
./infra/scripts/deploy-vps.sh restart api
./infra/scripts/deploy-vps.sh restart worker
./infra/scripts/deploy-vps.sh restart waha
./infra/scripts/deploy-vps.sh restart dashboard
./infra/scripts/deploy-vps.sh restart proxy

# Redémarrer toute la stack applicative (via wrapper ou systemd)
./infra/scripts/deploy-vps.sh restart
sudo systemctl restart san-wa.service

# Recharger / redémarrer les démons hôtes (Nginx et Docker)
sudo nginx -t && sudo systemctl reload nginx
sudo systemctl restart docker && sudo /usr/local/sbin/san-wa-deploy boot
```

#### 4. Réinstallation / Réparation idempotente des services hôtes pour diagnostic

Si le wrapper `/usr/local/sbin/san-wa-deploy`, `/etc/san-wa/gateway.conf`, le service `systemd`, le cron de sauvegarde, la règle `sudoers` ou le vhost Nginx semblent corrompus ou incomplets, réinstallez-les de façon idempotente **sans toucher aux volumes Docker, releases ni secrets `shared/.env`** :

```bash
# Depuis votre poste (ajoutez --skip-nginx sur CloudPanel/cPanel, --install-docker si Docker absent) :
./infra/scripts/provision-vps.sh \
  --host your-vps.example.com \
  --domain wa.example.com \
  --deploy-user <deploy-user> \
  --deploy-key ~/.ssh/san_wa_deploy

# Ou directement sur le VPS depuis un clone :
sudo ./infra/vps/bootstrap-vps.sh --deploy-user <deploy-user> --domain wa.example.com

# Puis valider immédiatement :
sudo /usr/local/sbin/san-wa-deploy doctor
```

---

## 11. Mises à jour de l'infrastructure

Après une modification de `infra/vps/` ou de `provision-vps.sh` :

```bash
git pull
./infra/scripts/provision-vps.sh --host your-vps.example.com --domain wa.example.com \
  --deploy-user san-wa --deploy-key ~/.ssh/san_wa_deploy
```

Le script réinstalle le wrapper, la configuration, systemd et Nginx, mais **conserve** `shared/.env`, les releases et les volumes Docker.

---

## 12. Dépannage

| Erreur | Cause | Correction |
| :--- | :--- | :--- |
| `[san-wa-deploy] ERREUR: SAN_WA_APP_DIR est vide` | Wrapper absent ou installé sans `/etc/san-wa/gateway.conf` | Relancez `provision-vps.sh` |
| `release courante introuvable dans ` (chemin vide) | Ancien wrapper sans configuration ; c'était le bug historique | Réinstallez le wrapper livré dans `infra/vps/san-wa-deploy` via `provision-vps.sh` |
| `Aucune release courante : .../current est absent` | Premier déploiement pas encore effectué | `./infra/scripts/deploy-vps.sh deploy` |
| `shared/.env est missing` | Secrets non générés | `provision-vps.sh` (le fichier est créé s'il manque) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` manquants ou refus auth PG | `shared/.env` copié depuis `.env.example` au lieu de `.env.production.example`, ou mot de passe désynchronisé avec `pg_data` | Complétez `POSTGRES_*` et `DATABASE_URL` dans `shared/.env`, ou alignez le mot de passe SQL dans le conteneur `postgres` (ou `--reset-env` sur une base vide) |
| `plusieurs répertoires applicatifs détectés` | Plusieurs anciens `shared/.env` existent | Relancez avec `--app-dir <chemin>` ; l'ancien fichier choisi est conservé |
| `Variable absente de shared/.env` | Ancien fichier de secrets incomplet | Éditez-le, ou sur une base vide relancez avec `--reset-env` (sauvegarde `.bak`) |
| `sudo: a password is required` | Règle sudoers absente ou mauvais compte | Vérifiez `/etc/sudoers.d/san-wa` et relancez le provisionnement |
| `rsync: command not found` | Déploiement manuel sans rsync | Installez `rsync` localement ou utilisez GitHub Actions |
| `docker: command not found` | Docker absent | `provision-vps.sh --install-docker` |
| `permission denied ... docker.sock` | Commande exécutée sans `sudo` | Utilisez `sudo san-wa-deploy ...` |
| Healthcheck `502` / échec | Stack non démarrée, TLS, DNS ou proxy | `deploy-vps.sh status`, `logs proxy`, `logs api`, vérifiez `curl -v https://<domaine>/health` |
| `Émission TLS échouée` | DNS pas encore propagé ou port 80 fermé | Corrigez le DNS, puis `certbot --nginx -d <domaine> --redirect` |
| `Configuration Nginx invalide` | Un vhost existant a été remplacé puis restauré | Le script restaure la sauvegarde dans `/root/nginx-backups/` ; corrigez puis relancez |
| Dashboard appelle `localhost:3333` | `NEXT_PUBLIC_API_URL` absent au build | Renseignez-le dans `shared/.env` et redéployez |
| Login admin impossible | Seed non exécuté | `deploy-vps.sh seed` |
| `no space left on device` | Images/releases accumulées | `docker system prune -af`, vérifiez `KEEP_RELEASES` |
| `Host key verification failed` (manuel) | Clé d'hôte inconnue | `ssh-keyscan -p <port> <hôte> >> ~/.ssh/known_hosts` |
| `Port 80/443 already in use` | Panneau ou autre service | Utilisez `--skip-nginx` et le reverse proxy du panneau |
| CI ne déploie pas | Secrets GitHub absents | `setup-gh-secrets.sh` ; un fork sans secrets saute le déploiement |

Diagnostic intégré :

```bash
./infra/scripts/deploy-vps.sh doctor
```

---

## 13. Checklist de sécurité

- [ ] `shared/.env` en `chmod 600`, propriétaire du compte de déploiement, jamais dans Git.
- [ ] Compte de déploiement non-root, clé SSH dédiée, sudoers limité au wrapper.
- [ ] `/usr/local/sbin/san-wa-deploy` en `root:root 0750` ; `/etc/san-wa/gateway.conf` en `root:root 0640`.
- [ ] `postgres`, `redis` et `waha` sans port publié sur l'hôte (réseau Docker `internal`).
- [ ] Reverse proxy TLS actif ; `/internal/` renvoie `403` ; SSE sans buffering.
- [ ] Vhost Nginx existant sauvegardé dans `/root/nginx-backups/` avant toute réinstallation.
- [ ] Sauvegardes quotidiennes actives et **restauration testée** (`docs/RUNBOOKS.md`).
- [ ] `ADMIN_SEED_PASSWORD` changé après la première connexion ; MFA admin activée si disponible.
- [ ] Mises à jour de sécurité de l'hôte et des images Docker planifiées.

---

## 14. Référence des fichiers

| Fichier | Rôle |
| :--- | :--- |
| [`.env.production.example`](../.env.production.example) | Modèle d'environnement production à placeholders (rendu vers `shared/.env`) |
| [`infra/docker-compose.dev.yml`](../infra/docker-compose.dev.yml) | Stack de développement locale sur loopback (PostgreSQL 16 + base test, Redis 7, WAHA) |
| [`infra/scripts/provision-vps.sh`](../infra/scripts/provision-vps.sh) | Orchestrateur local : rend les secrets, transfère et exécute le bootstrap |
| [`infra/vps/bootstrap-vps.sh`](../infra/vps/bootstrap-vps.sh) | Installateur root idempotent et autonome sur le VPS |
| [`infra/vps/san-wa-deploy`](../infra/vps/san-wa-deploy) | Wrapper root (`up`, `boot`, `stop`, `restart`, `rollback`, `status`, `logs`, `backup`, `seed`, `doctor`) |
| [`infra/vps/san-wa.service`](../infra/vps/san-wa.service) | Unité systemd de démarrage au reboot |
| [`infra/vps/san-wa-backup.cron`](../infra/vps/san-wa-backup.cron) | Sauvegarde PostgreSQL quotidienne |
| [`infra/vps/nginx-site.conf.template`](../infra/vps/nginx-site.conf.template) | Vhost Nginx de référence |
| [`infra/scripts/deploy-vps.sh`](../infra/scripts/deploy-vps.sh) | Déploiement/restart/rollback/status depuis votre poste |
| [`docs/RUNBOOKS.md`](./RUNBOOKS.md) | Procédures de crise, audit et restauration |
| [`docs/INFRA.md`](./INFRA.md) | Cartographie réseau et topologie |
