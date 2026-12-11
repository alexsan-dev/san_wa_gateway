# MANUEL D'EXPLOITATION & PROCÉDURES DE CRISE (RUNBOOKS)

> **Règle Cardinale de Réversibilité :** Chaque procédure critique inclut son retour arrière immédiat (*Rollback Command*) exécutable en moins de 30 secondes. Zéro secret ni donnée d'infrastructure privée dans ce fichier.

---

## FICHE #01 : ÉCHEC OU RÉGRESSION APRÈS UN DÉPLOIEMENT

### Symptôme
Le healthcheck `https://wa.example.com/health` renvoie `502`/`500` ou une régression fonctionnelle est observée après la mise en ligne d'une nouvelle release.

### Rollback Immédiat (`< 30 s`)
Le workflow GitHub Actions exécute ce rollback automatiquement en cas d'échec de la sonde santé. En manuel :

```bash
# Depuis votre machine locale (avec VPS_HOST & VPS_USER dans l'environnement ou .env.deploy) :
./infra/scripts/deploy-vps.sh rollback
./infra/scripts/deploy-vps.sh rollback 20261209_155458_abc1234   # release explicite

# Ou directement sur le VPS :
ssh <deploy-user>@your-vps.example.com "sudo /usr/local/sbin/san-wa-deploy rollback"

# Vérifier l'état et le healthcheck :
./infra/scripts/deploy-vps.sh status
./infra/scripts/deploy-vps.sh doctor
curl -fsS https://wa.example.com/health
```

> **Attention migrations :** le rollback rebascule le code et les images Docker, **pas** le schéma PostgreSQL. Les migrations doivent rester rétro-compatibles. Une migration destructive impose une restauration de dump (Fiche #02).

---

## FICHE #02 : RESTAURATION BASE DE DONNÉES POSTGRESQL (DISASTER RECOVERY)

### Symptôme
Corruption logique ou perte de données applicatives (`apps`, `api_keys`, `wa_sessions`, `flows`).

### Procédure Sécurisée avec Validation Éphémère Préalable

```bash
# APP_DIR est affiché par: sudo /usr/local/sbin/san-wa-deploy app-dir
APP_DIR="$(sudo /usr/local/sbin/san-wa-deploy app-dir)"

# 1. Lister les sauvegardes disponibles sur le VPS (en tant que root)
ls -lh "${APP_DIR}/backups/postgres/"

# 2. Vérifier l'intégrité du dump cible (checksum généré par le wrapper)
cd "${APP_DIR}/backups/postgres"
sha256sum -c "<FICHIER_A_RESTAURER>.dump.sha256"

# 3. Valider d'abord le dump dans un conteneur éphémère isolé
DUMP="${APP_DIR}/backups/postgres/<FICHIER_A_RESTAURER>.dump"
docker run -d --rm --name pg-verify \
  -e POSTGRES_USER=san_wa -e POSTGRES_PASSWORD=tmp -e POSTGRES_DB=san_whatsapp_api \
  postgres:16-alpine
sleep 3
docker exec -i pg-verify pg_restore -U san_wa -d san_whatsapp_api --clean --if-exists < "$DUMP"
docker exec pg-verify psql -U san_wa -d san_whatsapp_api -c "SELECT count(*) FROM admin_users;"
docker rm -f pg-verify

# 4. Arrêter API et Workers avant écriture pour garantir la cohérence
docker stop san-whatsapp-gateway-api-1 san-whatsapp-gateway-worker-1

# 5. Restaurer dans le conteneur postgres de production
docker exec -i san-whatsapp-gateway-postgres-1 \
  pg_restore -U san_wa -d san_whatsapp_api --clean --if-exists < "$DUMP"

# 6. Redémarrer la stack complète et vérifier /health
sudo /usr/local/sbin/san-wa-deploy boot
curl -fsS http://127.0.0.1:3000/health
```

> Si le dump restauré provient d'une version antérieure du schéma, appliquez les migrations avec `sudo /usr/local/sbin/san-wa-deploy up` (le code courant est reconstruit et migré) avant de valider l'application.

---

## FICHE #03 : SESSION WAHA EN `FAILED` OU EXPIRATION QR CODE

### Symptôme
La page `/pair#t=...` affiche une expiration, ou la session WAHA côté sidecar passe en `FAILED`/`STOPPED`.

### Procédure de Diagnostic & Reprise

```bash
# 1. Inspecter les logs récents WAHA et API
./infra/scripts/deploy-vps.sh logs waha 80
./infra/scripts/deploy-vps.sh logs api 80

# 2. Vérifier que la session DB est liée à "default" (WAHA Core = session unique "default")
# Puis générer un nouveau lien QR depuis le Dashboard (/sessions -> Lien QR)
# ou révoquer les anciens jetons si verrou 409 actif ("Révoquer liens").
```

### Rollback si régression de version WAHA
Épingler l'image précédente dans `WAHA_IMAGE` dans `<APP_DIR>/shared/.env` (`sudo san-wa-deploy app-dir` pour l'obtenir), puis lancer `./infra/scripts/deploy-vps.sh restart waha` (ou `sudo /usr/local/sbin/san-wa-deploy boot`) pour recréer le conteneur avec l'image épinglée.

---

## FICHE #04 : CIRCUIT BREAKER WHATSAPP `timelock_463` DÉCLENCHÉ

### Symptôme
Une session passe en statut `timelock_463`, la file BullMQ associée est en pause et la création de lien QR renvoie `SESSION_TIMELOCK_463`.

### Procédure
1. **Ne pas forcer** de ré-appairage prématuré (l'API bloque volontairement avant expiration de `timelockUntil`).
2. Vérifier la cadence `perMinuteLimit` / `dailyLimit` configurée dans **Applications → Matrice Quotas** et inspecter `/logs` pour identifier un éventuel spam d'une app cliente (suspendre l'app ou abaisser ses limites si nécessaire).
3. Vérifier si un **proxy sticky ISP/résidentiel** propre est configuré sur la session.
4. Une fois `timelockUntil` expiré, réactiver la session depuis `/sessions`.

---

## FICHE #05 : CERTIFICAT SSL LET'S ENCRYPT / ERREUR DNS NGINX

### Symptôme
Avertissement navigateur auto-signé ou erreur `NXDOMAIN` lors d'une première mise en production.

### Procédure
1. Vérifier que le champ DNS **A** de `wa.example.com` pointe vers `<YOUR_VPS_IP>` (`dig +short wa.example.com`).
2. Émettre ou renouveler le certificat Let's Encrypt via Certbot (`certbot --nginx -d wa.example.com`) ou votre panneau de gestion TLS.
3. En cas d'incident sur le vhost Nginx modifié, restaurer immédiatement la sauvegarde Nginx d'origine (`< 10 s`) :

```bash
# Rollback vhost Nginx (en root) :
ls -lt /root/nginx-backups/wa.example.com.conf.bak.* | head -n 1
cp -a /root/nginx-backups/wa.example.com.conf.bak.<TIMESTAMP> /etc/nginx/sites-enabled/wa.example.com.conf
nginx -t && systemctl reload nginx
```

---

## FICHE #06 : BASCULE DRIVER WHATSAPP D'URGENCE (`< 30 s`)

### Objectif
Remplacer `waha_gows` par `baileys` ou `meta_cloud` sans perte de quotas, clés API, historique ni flows FSM.

```bash
# 1. Modifier WA_DRIVER dans <APP_DIR>/shared/.env
#    Valeurs : waha_gows | baileys | meta_cloud
# 2. Recharger api + worker (recrée les conteneurs avec le nouvel environnement, sans rebuild) :
./infra/scripts/deploy-vps.sh restart api && ./infra/scripts/deploy-vps.sh restart worker
# ou, sur le VPS :
ssh <deploy-user>@your-vps.example.com "sudo /usr/local/sbin/san-wa-deploy restart"
# 3. Vérifier le driver actif via /health :
curl -fsS https://wa.example.com/health
```

---

## FICHE #07 : WRAPPER ABSENT, RELEASE INTROUVABLE OU SUDO SANS MOT DE PASSE

### Symptômes

- `[san-wa-deploy] Erreur: release courante introuvable dans ` (chemin vide) ;
- `/usr/local/sbin/san-wa-deploy: command not found` ;
- `sudo: a password is required` pendant la CI ou `deploy-vps.sh` ;
- `SAN_WA_APP_DIR est vide`.

### Cause

Le wrapper root et sa configuration `/etc/san-wa/gateway.conf` ne sont pas installés, ou un ancien wrapper sans configuration est encore présent. Ce n'est **pas** un problème de code applicatif : la CI ne peut pas installer un binaire root à distance sans le provisionneur.

### Correction

Depuis votre poste, à la racine du dépôt :

```bash
./infra/scripts/provision-vps.sh \
  --host your-vps.example.com \
  --domain wa.example.com \
  --deploy-user <deploy-user> \
  --deploy-key ~/.ssh/san_wa_deploy
```

Puis vérifiez :

```bash
ssh <deploy-user>@your-vps.example.com "sudo -n /usr/local/sbin/san-wa-deploy app-dir"
ssh <deploy-user>@your-vps.example.com "sudo -n /usr/local/sbin/san-wa-deploy doctor"
```

- Si CloudPanel impose un chemin `htdocs/<domaine>`, ajoutez `--app-dir /home/<deploy-user>/htdocs/<domaine>`.
- Si le diagnostic signale `shared/.env` absent, le provisionneur le régénère uniquement s'il manque ; sinon, restaurez votre sauvegarde de secrets.
- Ne modifiez jamais le wrapper directement sur le VPS : réinstallez-le depuis `infra/vps/san-wa-deploy` pour garder le dépôt comme source de vérité.

---

## FICHE #08 : AUDIT COMPLET, DIAGNOSTIC LOGS & REDÉMARRAGE / RÉINSTALLATION DES SERVICES

### Objectif
Diagnostiquer rapidement une panne multi-couches (`502`, erreur Worker/WAHA, quota Redis, service systemd ou Nginx en erreur) puis redémarrer ou réinstaller proprement les services sans perte de données.

### 1. Triage rapide (`< 60 s`)

```bash
# Depuis votre poste :
./infra/scripts/deploy-vps.sh doctor
./infra/scripts/deploy-vps.sh status
./infra/scripts/deploy-vps.sh logs api 150
./infra/scripts/deploy-vps.sh logs worker 150
./infra/scripts/deploy-vps.sh logs waha 150
```

### 2. Inspection système, Nginx, PostgreSQL & Redis (sur le VPS)

```bash
# Journaux systemd, cron backup et Nginx hôte
sudo journalctl -u san-wa.service -n 100 --no-pager
sudo tail -n 100 /var/log/san-wa-backup.log
sudo tail -n 100 /var/log/nginx/error.log

# État des services hôtes, mémoire et disque
sudo systemctl status docker nginx san-wa.service --no-pager
docker stats --no-stream
df -h && docker system df

# Contrôle PG + politique mémoire Redis BullMQ (doit afficher noeviction)
docker exec san-whatsapp-gateway-postgres-1 sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
docker exec san-whatsapp-gateway-redis-1 redis-cli INFO memory | grep -E 'used_memory_human|maxmemory_human|maxmemory_policy'
```

### 3. Redémarrage propre & réinstallation idempotente des services hôtes

```bash
# Redémarrer un service Docker ciblé ou toute la stack (sans rebuild, recharge shared/.env)
./infra/scripts/deploy-vps.sh restart api
./infra/scripts/deploy-vps.sh restart

# Recharger Nginx ou relancer systemd sur le VPS
sudo nginx -t && sudo systemctl reload nginx
sudo systemctl restart san-wa.service

# Réinstaller wrapper, /etc/san-wa/gateway.conf, systemd, cron, sudoers (conserve secrets & données)
./infra/scripts/provision-vps.sh --host your-vps.example.com --domain wa.example.com --deploy-user <deploy-user> --deploy-key ~/.ssh/san_wa_deploy
# Ajoutez --skip-nginx si vous utilisez CloudPanel/cPanel.
```
