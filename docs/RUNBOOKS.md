# Operations & Incident Response Runbooks (`docs/RUNBOOKS.md`)

> **Core Reversibility Rule:** Every critical procedure includes an immediate rollback command executable in under 30 seconds. All examples use generic placeholders and never store real secrets or private hosts.

---

## RUNBOOK #01: Deployment Failure or Functional Regression

### Symptom
`https://wa.example.com/health` returns `502`/`500`, containers fail healthchecks after an upgrade, or a functional regression appears in production.

### Immediate Rollback (`< 30s`)

```bash
# [Run on VPS as root / sudo]
sudo san-wa rollback
# Or roll back to an explicit release ID or GHCR image tag:
sudo san-wa rollback <RELEASE_ID_OR_IMAGE_TAG>

# Verify service state and live healthcheck:
sudo san-wa status
sudo san-wa doctor
curl -fsS https://wa.example.com/health
```

If optional GitHub Actions CI/CD is enabled, the workflow invokes this rollback automatically when `/health` fails. You can also trigger it from a configured workstation:

```bash
# [Run on local workstation (optional CI/CD helper)]
./infra/scripts/deploy-vps.sh rollback
```

> **Schema migration note:** `san-wa rollback` reverts application containers and code (`current` symlink), **not** PostgreSQL DDL schema changes. Database migrations must remain backwards-compatible; destructive changes require a dump restore (Runbook #02).

---

## RUNBOOK #02: PostgreSQL Database Restore (Disaster Recovery)

### Symptom
Logical data corruption, accidental deletion of `apps`, `api_keys`, `wa_sessions`, or `flows`, or recovery from a destructive schema change.

### Safe Restore Procedure with Ephemeral Verification

```bash
# [Run on VPS as root / sudo]
APP_DIR="$(sudo san-wa app-dir)"

# 1. List available backups and verify checksum
ls -lh "${APP_DIR}/backups/postgres/"
cd "${APP_DIR}/backups/postgres"
sha256sum -c "<BACKUP_FILE>.dump.sha256"

# 2. Optional: smoke-test restore in an isolated temporary container
DUMP="${APP_DIR}/backups/postgres/<BACKUP_FILE>.dump"
docker run -d --rm --name pg-verify \
  -e POSTGRES_USER=san_wa -e POSTGRES_PASSWORD=tmp -e POSTGRES_DB=san_whatsapp_api \
  postgres:16-alpine
sleep 3
docker exec -i pg-verify pg_restore -U san_wa -d san_whatsapp_api --clean --if-exists < "$DUMP"
docker exec pg-verify psql -U san_wa -d san_whatsapp_api -c "SELECT count(*) FROM admin_users;"
docker rm -f pg-verify

# 3. Restore live database (supports both bundled PostgreSQL and external DATABASE_URL)
sudo san-wa restore "${DUMP}"

# 4. Verify runtime health
sudo san-wa doctor
curl -fsS https://wa.example.com/health
```

`san-wa restore` validates `.sha256` checksums, restores the dump, runs Drizzle migrations (`migrate.js`) to align the schema, restarts the stack, and confirms `/health` readiness.

---

## RUNBOOK #03: WAHA Session `FAILED` or QR Pairing Expiration

### Symptom
`/pair#t=...` displays an expired/consumed screen, or a WhatsApp session transitions to `FAILED` / `STOPPED` inside the WAHA sidecar.

### Diagnostic & Recovery

```bash
# [Run on VPS as root / sudo]
sudo san-wa logs waha 100
sudo san-wa logs api 100
```

1. Confirm whether the session in PostgreSQL uses identifier `default` (required for single-session open-source WAHA Core; scale to WAHA Plus for multiple numbers).
2. In the Dashboard under **WhatsApp Sessions (`/sessions`)**, click **QR Link** to generate a fresh pairing URL. If a `409` single-viewer lock is active from another tab, click **Revoke links** first.
3. If a `WAHA_IMAGE` upgrade caused the failure, pin the prior working tag in `<APP_DIR>/shared/.env` (`WAHA_IMAGE=...`) and restart WAHA:
   ```bash
   # [Run on VPS as root / sudo]
   sudo san-wa restart waha
   ```

---

## RUNBOOK #04: WhatsApp `timelock_463` Circuit Breaker Triggered

### Symptom
A session switches to `timelock_463`, its BullMQ outbound queue pauses automatically, and creating a new pairing link returns `SESSION_TIMELOCK_463`.

### Procedure
1. **Do not force immediate re-pairing.** The API deliberately rejects pairing until `timelockUntil` expires to reduce permanent ban risk.
2. Open **Apps & Quotas (`/apps`)** and **Logs & DLQ (`/logs`)** to identify abusive bursts from a client app; lower `perMinuteLimit` / `dailyLimit` or suspend the offending app if needed.
3. Verify a clean sticky residential/ISP proxy is attached to the session if running from datacenter IP ranges.
4. Once `timelockUntil` expires, re-enable and re-pair the session from **WhatsApp Sessions (`/sessions`)**.

---

## RUNBOOK #05: Let's Encrypt Certificate or Nginx Reverse Proxy Errors

### Symptom
Browser TLS warning, `NXDOMAIN` during certificate issuance, or `502` after editing host Nginx vhosts.

### Procedure
1. Verify DNS propagation (`A` / `AAAA` pointing to `<YOUR_VPS_IP>`):
   ```bash
   # [Run on VPS or workstation]
   dig +short wa.example.com
   ```
2. Issue or renew Let's Encrypt certificate (standalone Nginx mode):
   ```bash
   # [Run on VPS as root / sudo]
   sudo certbot --nginx -d wa.example.com --redirect
   ```
3. Restore previous host Nginx configuration backup if needed (`bootstrap-vps.sh` saves backups in `/root/nginx-backups/`):
   ```bash
   # [Run on VPS as root / sudo]
   ls -lt /root/nginx-backups/ | head -n 5
   cp -a /root/nginx-backups/wa.example.com.conf.bak.<TIMESTAMP> /etc/nginx/sites-enabled/wa.example.com.conf
   nginx -t && systemctl reload nginx
   ```

---

## RUNBOOK #06: Emergency `WA_DRIVER` Engine Swap (`< 30s`)

### Objective
Keep the underlying WhatsApp transport behind `WhatsAppProviderPort` swappable without losing apps, `san_live_*` keys, quotas, logs, or Hybrid FSM flows.

> **Current driver availability:** `waha_gows` is the active production driver. `baileys` and `meta_cloud` are intentionally **disabled (fail-closed, HTTP `501 DRIVER_NOT_IMPLEMENTED`, inbound webhooks rejected with `401`)** as roadmap/beta placeholders until full real transport and HMAC verification are implemented.

```bash
# [Run on VPS as root / sudo]
APP_DIR="$(sudo san-wa app-dir)"
# Edit WA_DRIVER in ${APP_DIR}/shared/.env (production value: waha_gows)
sudo nano "${APP_DIR}/shared/.env"

# Recreate api and worker to apply updated environment (no rebuild required):
sudo san-wa restart api
sudo san-wa restart worker
curl -fsS https://wa.example.com/health
```

---

## RUNBOOK #07: Missing CLI, Empty Release Path, or Sudo Errors

### Symptoms
- `/usr/local/sbin/san-wa: command not found` or `SAN_WA_APP_DIR is not configured`
- Legacy wrapper error reporting missing `SAN_WA_APP_DIR` or empty current release path
- `sudo: a password is required` during automated CI/CD deploys

### Root Cause & Fix
Host configuration (`/etc/san-wa/san-wa.conf`), CLI wrapper (`/usr/local/sbin/san-wa`), or `/etc/sudoers.d/san-wa` is missing or stale. Never hand-edit host wrappers on the VPS; re-run the idempotent installer directly from the repository:

```bash
# [Run on VPS as root / sudo]
cd /opt/san-wa-src && git pull
sudo ./install.sh --domain wa.example.com --proxy-mode existing --non-interactive
sudo san-wa doctor
```

If deploying into a specific CloudPanel/panel user directory, pass `--vhost-user <vhost-user>` and `--app-dir /home/<vhost-user>/htdocs/wa.example.com`. Existing `shared/.env` secrets and Docker volumes are automatically preserved unless `--reset-env` is specified.

---

## RUNBOOK #08: Admin Lockout (Lost Password or 2FA Device)

### Symptom
Administrator cannot sign in because both password and all 8 recovery codes are lost, or Authenticator device was wiped.

### Break-Glass Recovery

```bash
# [Run on VPS as root / sudo]
sudo san-wa reset-password --email admin@example.com --disable-2fa
```

This resets the `Argon2id` password hash, disables TOTP 2FA, revokes all active dashboard sessions for that admin, and lets you log in immediately and re-enroll 2FA on `/settings`.

---

## RUNBOOK #09: Full Multi-Layer Diagnostics & Host Service Repair

```bash
# [Run on VPS as root / sudo]
sudo san-wa doctor
sudo san-wa status
sudo san-wa logs api 150
sudo san-wa logs worker 150
sudo san-wa logs waha 150

# Host systemd, backup cron, Docker & Nginx inspection
sudo journalctl -u san-wa.service -n 100 --no-pager
sudo tail -n 100 /var/log/san-wa-backup.log
sudo tail -n 100 /var/log/nginx/error.log
sudo systemctl status docker nginx san-wa.service --no-pager
docker stats --no-stream
df -h && docker system df

# Verify bundled Redis policy (must report maxmemory-policy = noeviction)
docker exec san-whatsapp-gateway-redis-1 redis-cli CONFIG GET maxmemory-policy
```
