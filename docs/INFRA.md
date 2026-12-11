# CARTOGRAPHIE D'INFRASTRUCTURE DE RÉFÉRENCE (SELF-HOSTED)

> **Cible :** Production VPS Linux (Docker Compose + Reverse Proxy TLS)  
> **Politique de Confidentialité :** Architecture générique de référence — zéro secret, zéro IP privée, zéro nom d'hôte réel.

---

## 1. TOPOLOGIE SERVEUR RECOMMANDÉE

| Rôle | Exemple Hôte / FQDN | Capacité & OS Recommandés | Logiciels & Runtimes | Exposition Réseau |
| :--- | :--- | :--- | :--- | :--- |
| **Serveur Web, API & Sidecar WAHA** | `your-vps.example.com` (`<YOUR_VPS_IP>`) | Ubuntu Linux `22.04/24.04 LTS` · `4–8 Go RAM` | Docker Engine `24+`, Compose v2/v5, Nginx (ou Caddy / Traefik), Node `22` (containers) | Ports publics `80/443` uniquement via le reverse proxy hôte |

> Sur un serveur mutualisé avec d'autres services (ex. serveur mail, autres sites web), laissez les ports existants isolés et exposez exclusivement le proxy Nginx Docker sur `127.0.0.1:${PROXY_BIND_PORT:-3000}`.

---

## 2. ARCHITECTURE DES RÉSEAUX & CONTENEURS DOCKER (`san-whatsapp-gateway`)

La stack est orchestrée par [infra/docker-compose.yml](../infra/docker-compose.yml) sous un nom de projet fixe (`san-whatsapp-gateway`) afin de préserver les volumes persistants lors des changements de release :

| Conteneur | Image | Réseaux Docker | Rôle & Limite Mémoire |
| :--- | :--- | :--- | :--- |
| `postgres` | `postgres:16-alpine` | `internal` uniquement | Persistance ACID (`pg_data`), `512m` — aucune exposition externe ni Internet |
| `redis` | `redis:7-alpine` | `internal` uniquement | Files BullMQ, verrous QR mono-spectateur, idempotence Lua, AOF `noeviction` (`256m`) |
| `waha` | `devlikeapro/waha:gows` | `internal` + `edge` | Moteur WhatsApp WebSocket Go sans Chromium (`waha_sessions`, `1280m`), healthcheck `/ping` |
| `api` | Build [Dockerfile.api](../infra/docker/Dockerfile.api) | `internal` + `edge` | Control Plane Fastify HTTP/SSE (`3333`, `384m`) |
| `worker` | Build [Dockerfile.api](../infra/docker/Dockerfile.api) | `internal` + `edge` | Consommateurs BullMQ Anti-Ban (`concurrency: 1`/session) + Outbox Webhooks HMAC (`384m`) |
| `dashboard` | Build [Dockerfile.dashboard](../infra/docker/Dockerfile.dashboard) | `internal` + `edge` | Interface Next.js 15 & page isolée `/pair` (`3000`, `384m`) |
| `proxy` | `nginx:1.27-alpine` | `edge` | Routage interne `/api/` → `api:3333`, `/internal/` → `403`, `/` → `dashboard:3000`, bind `127.0.0.1:3000:80` (`128m`) |

> **Empreinte observée :** ~`590–660 MiB` consommés au repos sur les `3.25 GiB` de plafonds `mem_limit` (< `3.5 Go`).

---

## 3. REVERSE PROXY HTTPS & ISOLATION SÉCURITÉ

- **Vhost hôte de référence :** [`infra/vps/nginx-site.conf.template`](../infra/vps/nginx-site.conf.template), installé par `provision-vps.sh` sous `/etc/nginx/sites-available/<domaine>.conf` (sauvegarde préalable recommandée dans `/root/nginx-backups/`).
- **Proxy amont :** `http://127.0.0.1:3000` (conteneur `proxy` Nginx).
- **Directives critiques à appliquer sur le reverse proxy hôte :**
  - `location /internal/` → `return 403;` (bloque tout accès externe à `/internal/webhooks/waha`).
  - `location ~ ^/api/v1/(pairing/stream|events/stream)$` → `proxy_buffering off;`, `proxy_cache off;`, `proxy_read_timeout 3600s;`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`.
  - `location /api/v1/pairing/` & `location /pair` → `Referrer-Policy: no-referrer`, `Cache-Control: no-store`.
- **Panneau d'hébergement (CloudPanel, cPanel, Plesk) :** utilisez l'option `--skip-nginx` du provisionneur et configurez le reverse proxy du panneau vers `http://127.0.0.1:3000`.

---

## 4. ARBORESCENCE DES RELEASES, AUTOMATISATION & SÉCURITÉ SSH

`<APP_DIR>` vaut par défaut `/home/<deploy-user>`. Il est configurable via `provision-vps.sh --app-dir <chemin>` (ex. CloudPanel : `/home/<deploy-user>/htdocs/<domaine>`) et stocké dans `/etc/san-wa/gateway.conf`. Sans `--app-dir`, le provisionneur détecte un `shared/.env` existant et réutilise son répertoire parent. La CI lit la valeur finale via `san-wa-deploy app-dir`, donc aucun chemin n'est dupliqué dans les secrets GitHub.

```text
<APP_DIR>/
├── current -> <APP_DIR>/releases/<RELEASE_ID>
├── releases/
│   └── <RELEASE_ID>/             # Sources applicatives (5 dernières conservées)
├── shared/
│   └── .env                      # Secrets production (chmod 600, persistant)
└── backups/
    └── postgres/                 # Dumps pg_dump -Fc + .sha256 (rétention 7 jours)
```

- **Séparation des privilèges :**
  - `root@your-vps.example.com` possède le wrapper `/usr/local/sbin/san-wa-deploy` (`root:root 0750`), la configuration `/etc/san-wa/gateway.conf` (`root:root 0640`), l'unité `systemd` `san-wa.service` et `/etc/cron.d/san-wa-backup` (`03:15` UTC).
  - `<deploy-user>@your-vps.example.com` déploie le code sans accès root global, avec un droit sudoers restreint (`NOPASSWD: /usr/local/sbin/san-wa-deploy *`).
- **Sources livrées dans le dépôt :**
  - [`infra/vps/san-wa-deploy`](../infra/vps/san-wa-deploy) — wrapper root (`up`, `boot`, `stop`, `rollback`, `status`, `logs`, `backup`, `seed`, `doctor`, `app-dir`, `current-release`).
  - [`infra/vps/bootstrap-vps.sh`](../infra/vps/bootstrap-vps.sh) — installateur root idempotent.
  - [`infra/scripts/provision-vps.sh`](../infra/scripts/provision-vps.sh) — orchestrateur local (secrets, transfert, exécution).
- **Cycle de déploiement :** la CI extrait une release immuable, le wrapper construit des images taguées `<RELEASE_ID>`, applique les migrations Drizzle, démarre la stack, vérifie `/health`, puis bascule `current`. Les images des releases conservées permettent un rollback rapide sans reconstruction.

---

## 5. POLITIQUE DE SAUVEGARDE & ÉPREUVE DE RESTAURATION

- **Exécution automatique :** cron quotidien à `03:15` UTC (`sudo /usr/local/sbin/san-wa-deploy backup`) : `pg_dump -Fc` -> `san_wa_<TS>.dump`, checksum `.sha256`, permissions `600`, rétention glissante `7 jours`.
- **Exécution manuelle :** `./infra/scripts/deploy-vps.sh backup` ou `sudo san-wa-deploy backup`.
- **Preuve de restauration :** validation périodique par restauration sur un conteneur éphémère `postgres:16-alpine` (`docker run --rm`) avec contrôle d'intégrité SQL avant suppression du conteneur temporaire (procédure détaillée dans [RUNBOOKS.md](./RUNBOOKS.md)).

---

## 6. PROVISIONNEMENT & FICHIERS SYSTÈME

| Élément | Source dépôt | Destination VPS |
| :--- | :--- | :--- |
| Wrapper root | `infra/vps/san-wa-deploy` | `/usr/local/sbin/san-wa-deploy` (`root:root 0750`) |
| Configuration | généré par `bootstrap-vps.sh` | `/etc/san-wa/gateway.conf` (`root:root 0640`) |
| Service systemd | `infra/vps/san-wa.service` | `/etc/systemd/system/san-wa.service` |
| Cron backup | `infra/vps/san-wa-backup.cron` | `/etc/cron.d/san-wa-backup` |
| Sudoers | généré par `bootstrap-vps.sh` | `/etc/sudoers.d/san-wa` (`0440`) |
| Vhost Nginx | `infra/vps/nginx-site.conf.template` | `/etc/nginx/sites-available/<domaine>.conf` |

Procédure complète : [DEPLOYMENT.md](./DEPLOYMENT.md).
