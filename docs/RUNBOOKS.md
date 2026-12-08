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

# Ou directement sur le VPS :
ssh <deploy-user>@your-vps.example.com "sudo /usr/local/sbin/san-wa-deploy rollback"

# Vérifier l'état et le healthcheck :
./infra/scripts/deploy-vps.sh status
curl -fsS https://wa.example.com/health
```

---

## FICHE #02 : RESTAURATION BASE DE DONNÉES POSTGRESQL (DISASTER RECOVERY)

### Symptôme
Corruption logique ou perte de données applicatives (`apps`, `api_keys`, `wa_sessions`, `flows`).

### Procédure Sécurisée avec Validation Éphémère Préalable

```bash
# 1. Lister les sauvegardes disponibles sur le VPS (en tant que root)
ls -lh /home/<deploy-user>/backups/postgres/

# 2. Valider d'abord le dump cible dans un conteneur éphémère isolé
DUMP="/home/<deploy-user>/backups/postgres/<FICHIER_A_RESTAURER>.dump"
docker run -d --rm --name pg-verify \
  -e POSTGRES_USER=san_wa -e POSTGRES_PASSWORD=tmp -e POSTGRES_DB=san_whatsapp_api \
  postgres:16-alpine
sleep 3
docker exec -i pg-verify pg_restore -U san_wa -d san_whatsapp_api --clean --if-exists < "$DUMP"
docker exec pg-verify psql -U san_wa -d san_whatsapp_api -c "SELECT count(*) FROM admin_users;"
docker rm -f pg-verify

# 3. Stopper API et Workers avant écriture pour garantir la cohérence
docker stop san-whatsapp-gateway-api-1 san-whatsapp-gateway-worker-1

# 4. Restaurer dans le conteneur postgres de production
docker exec -i san-whatsapp-gateway-postgres-1 \
  pg_restore -U san_wa -d san_whatsapp_api --clean --if-exists < "$DUMP"

# 5. Redémarrer la stack complète et vérifier /health
/usr/local/sbin/san-wa-deploy boot
curl -fsS http://127.0.0.1:3000/health
```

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
Épingler l'image précédente dans `WAHA_IMAGE` dans `/home/<deploy-user>/shared/.env`, puis lancer `sudo /usr/local/sbin/san-wa-deploy boot`.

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
# 1. Modifier WA_DRIVER dans /home/<deploy-user>/shared/.env
#    Valeurs : waha_gows | baileys | meta_cloud
# 2. Recharger api + worker :
ssh <deploy-user>@your-vps.example.com "sudo /usr/local/sbin/san-wa-deploy boot"
# 3. Vérifier le driver actif via /health :
curl -fsS https://wa.example.com/health
```
