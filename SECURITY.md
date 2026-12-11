# Politique de Sécurité (`SECURITY.md`)

## 1. Signalement Responsable d'une Vulnérabilité

Si vous découvrez une faille de sécurité dans **SAN WhatsApp Gateway**, **n'ouvrez pas d'issue GitHub publique**.

Utilisez de préférence un signalement privé via **GitHub Security Advisories** sur ce dépôt :
- `https://github.com/alexsan-dev/san_whatsapp_api/security/advisories/new`

Merci d'inclure autant d'informations que possible pour reproduire le problème de manière fiable :
- Version ou commit concerné (`git rev-parse HEAD`).
- Endpoint HTTP, worker ou composant Dashboard impacté.
- Scénario de reproduction étape par étape et preuve de concept minimale.
- Évaluation de l'impact potentiel (fuite de secret, contournement BOLA/IDOR, SSRF, XSS, etc.).

---

## 2. Garanties de Sécurité Implémentées dans le Projet

- **Authentification Administrateur :** mots de passe hachés avec `Argon2id`, sessions par cookies `HttpOnly`, limitation de débit dédiée sur `POST /api/v1/auth/login` (`10/min` hors tests) et `POST /api/v1/pairing/claim` (`15/min`).
- **Clés API & Isolation Multi-Apps (Anti-BOLA/IDOR) :** clés `san_live_*` hachées en `SHA-256` côté base, cache Redis `apikey:v1:*` invalidé immédiatement à la révocation/suspension, cloisonnement strict par `app_id` et quotas indépendants `(app_id, session_id)`.
- **Canal d'Appairage QR Isolé (`/pair#t=...`) :** jeton transmis uniquement dans le fragment d'URL `#t=` (jamais envoyé au serveur lors du `GET`), purge immédiate via `history.replaceState`, en-têtes `Referrer-Policy: no-referrer` et `Cache-Control: no-store`, verrou Redis `SET NX` mono-spectateur (`409` au deuxième onglet), cookie `HttpOnly; SameSite=Strict` et révocation atomique à l'ouverture de session.
- **Isolation Réseau & Webhooks Signés :** routes `/internal/*` bloquées côté reverse-proxy public (`HTTP 403`) et filtrées par IP privée, signature HMAC vérifiée en temps constant (`SHA-256` et `SHA-512` côté WAHA), chiffrement `AES-256-GCM` des secrets applicatifs et redaction Pino des champs sensibles.

---

## 3. Checklist de Durcissement Self-Hosting en Production

Avant d'exposer une instance en production :

1. **Générez tous les secrets aléatoirement** dans un fichier hors dépôt (ex. `<APP_DIR>/shared/.env`, permissions `chmod 600`). Le provisionneur `./infra/scripts/provision-vps.sh` le fait automatiquement à la première installation :
   - `POSTGRES_PASSWORD` (aléatoire fort),
   - `ENCRYPTION_KEY` (`openssl rand -hex 32` — 64 caractères hexadécimaux),
   - `WAHA_API_KEY` et `WAHA_WEBHOOK_SECRET` (`openssl rand -hex 24`),
   - `ADMIN_SEED_EMAIL` et `ADMIN_SEED_PASSWORD` (modifiés dès la première connexion).
2. **Restreignez les privilèges du wrapper :** `/usr/local/sbin/san-wa-deploy` doit rester `root:root 0750`, `/etc/san-wa/gateway.conf` `root:root 0640`, et le compte de déploiement ne doit avoir qu'un sudoers `NOPASSWD` limité à ce wrapper. Réinstallez-le depuis le dépôt via `provision-vps.sh`, jamais par copie manuelle non versionnée.
3. **Conservez les bases hors réseau public :** `postgres` et `redis` restent sur le réseau Docker `internal` uniquement ; le conteneur `proxy` est lié sur `127.0.0.1:3000` uniquement.
4. **Terminez TLS devant le proxy** (Nginx, Caddy, Traefik) avec HTTPS obligatoire, `proxy_buffering off` sur les flux SSE et `return 403` sur `/internal/`.
5. **Ne rendez jamais WAHA public :** gardez `WAHA_DASHBOARD_ENABLED=false`, `WHATSAPP_SWAGGER_ENABLED=false`, `WAHA_PRINT_QR=false` et aucun port publié sur l'hôte pour `waha`.
6. **Activez les sauvegardes PostgreSQL automatisées** (`pg_dump -Fc`, permissions `600`) et testez régulièrement leur restauration dans un conteneur éphémère. Le wrapper installe le cron `03:15` UTC et génère un checksum `.sha256`.
