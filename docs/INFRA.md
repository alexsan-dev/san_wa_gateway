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

- **Vhost hôte exemple :** `/etc/nginx/sites-enabled/wa.example.com.conf` (sauvegarde préalable recommandée dans `/root/nginx-backups/`).
- **Proxy amont :** `http://127.0.0.1:3000` (conteneur `proxy` Nginx).
- **Directives critiques à appliquer sur le reverse proxy hôte :**
  - `location /internal/` → `return 403;` (bloque tout accès externe à `/internal/webhooks/waha`).
  - `location = /api/v1/pairing/stream` & `location = /api/v1/events/stream` → `proxy_buffering off;`, `proxy_cache off;`, `proxy_read_timeout 3600s;`, `proxy_hide_header Referrer-Policy;`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`.
  - `location /api/v1/pairing/` & `location /pair` → `proxy_hide_header Referrer-Policy;`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`.

---

## 4. ARBORESCENCE DES RELEASES, AUTOMATISATION & SÉCURITÉ SSH

```text
/home/<deploy-user>/
├── current -> /home/<deploy-user>/releases/<TIMESTAMP>
├── releases/
│   └── <TIMESTAMP>/              # Sources applicatives (5 dernières conservées)
├── shared/
│   └── .env                      # Secrets production (chmod 600, persistant)
├── backups/
│   └── postgres/                 # Dumps pg_dump -Fc horodatés (rétention 7 jours)
└── www/wa.example.com/           # Webroot ACME (/.well-known/acme-challenge) si utilisé
```

- **Séparation des privilèges :**
  - `root@your-vps.example.com` possède le wrapper `/usr/local/sbin/san-wa-deploy` (`chmod 750`), l'unité `systemd` `san-wa.service` et `/etc/cron.d/san-wa-backup` (`03:15`).
  - `<deploy-user>@your-vps.example.com` déploie le code sans accès root global, avec un droit sudoers restreint (`NOPASSWD: /usr/local/sbin/san-wa-deploy *`).

---

## 5. POLITIQUE DE SAUVEGARDE & ÉPREUVE DE RESTAURATION

- **Exécution automatique :** cron quotidien à `03:15` UTC (`pg_dump -Fc` -> `san_wa_<TS>.dump`, permissions `600`, rétention glissante `7 jours`).
- **Preuve de restauration :** validation périodique par restauration sur un conteneur éphémère `postgres:16-alpine` (`docker run --rm`) avec contrôle d'intégrité SQL avant suppression du conteneur temporaire.
