# External PostgreSQL 16+ & Redis 7+ Setup (`docs/EXTERNAL_SERVICES.md`)

> When running SAN WhatsApp Gateway with external/managed databases (`--db-mode external`, `--redis-mode external`), Docker disables the bundled `postgres` and `redis` Compose profiles and connects directly to your existing database services via `DATABASE_URL` and `REDIS_URL`.

---

## 1. Requirements Summary

| Dependency | Minimum Version | Critical Configuration |
| :--- | :--- | :--- |
| **PostgreSQL** | `16+` | Dedicated database + owner role (for Drizzle DDL migrations), TLS recommended (`?sslmode=require`) |
| **Redis** | `7.0+` | **`maxmemory-policy noeviction`**, AOF persistence (`appendonly yes`), dedicated logical DB index (e.g. `/2`) |

---

## 2. Setting Up External PostgreSQL 16+

Run the following SQL statements as your PostgreSQL superuser (`postgres` or cloud admin role):

```sql
-- [Run on your PostgreSQL server as postgres superuser]
CREATE ROLE san_wa WITH LOGIN PASSWORD '<STRONG_POSTGRES_PASSWORD>';
CREATE DATABASE san_whatsapp_api OWNER san_wa ENCODING 'UTF8';
GRANT ALL PRIVILEGES ON DATABASE san_whatsapp_api TO san_wa;

\c san_whatsapp_api
GRANT ALL ON SCHEMA public TO san_wa;
```

### Network & Firewall Access (`pg_hba.conf`)

If PostgreSQL runs directly on the host outside Docker or on a remote database server:
1. Ensure PostgreSQL listens on the private network or Docker bridge interface (`listen_addresses` in `postgresql.conf`) — never expose PostgreSQL `5432` to the public Internet without firewall allowlisting + TLS.
2. Add an entry in `pg_hba.conf` permitting encrypted password authentication (`scram-sha-256`) from your SAN WhatsApp Gateway host / Docker bridge subnet:
   ```text
   hostssl san_whatsapp_api san_wa <GATEWAY_PRIVATE_IP_OR_CIDR> scram-sha-256
   ```
3. Reload PostgreSQL (`systemctl reload postgresql`).

### Connection String Format

```text
postgresql://san_wa:<URL_ENCODED_PASSWORD>@db.example.com:5432/san_whatsapp_api?sslmode=require
```

> If PostgreSQL runs directly on the **same VPS host** (outside Docker), bind it on a private/Docker bridge IP rather than public `0.0.0.0`, or enable host gateway resolution cleanly and test TCP connectivity before installing.

---

## 3. Setting Up External Redis 7+ (`noeviction` Required)

SAN WhatsApp Gateway stores **BullMQ outbound jobs**, **webhook outbox retries**, **distributed Lua idempotency keys**, **single-viewer QR pairing locks**, and **TOTP replay-protection keys** inside Redis. If Redis uses `volatile-lru` or `allkeys-lru`, active jobs and replay-protection keys can be silently dropped under memory pressure.

Configure `/etc/redis/redis.conf` (or managed Redis parameter group):

```conf
# Persistence & BullMQ safety
appendonly yes
appendfsync everysec
maxmemory 512mb
maxmemory-policy noeviction

# Authentication (recommended even on private networks)
requirepass <STRONG_REDIS_PASSWORD>
```

Verify your active Redis policy before installation:

```bash
# [Run on Redis host or private client]
redis-cli -h redis.example.com -p 6379 -a "<STRONG_REDIS_PASSWORD>" CONFIG GET maxmemory-policy
# Expected output:
# 1) "maxmemory-policy"
# 2) "noeviction"
```

### Connection String Format

```text
# Plain TCP on isolated private LAN / VPC:
redis://:<URL_ENCODED_PASSWORD>@redis.example.com:6379/2

# TLS-encrypted Redis (recommended for managed cloud Redis):
rediss://:<URL_ENCODED_PASSWORD>@redis.example.com:6379/2
```

> Using logical database `/2` keeps gateway keys separate from other applications sharing the same Redis server.

---

## 4. Installing SAN WhatsApp Gateway with External Services

Pass `--db-mode external` and/or `--redis-mode external` to `./install.sh` (you can mix modes — for example bundled PostgreSQL with external Redis):

```bash
# [Run on VPS as root / sudo]
sudo ./install.sh \
  --domain wa.example.com \
  --proxy-mode existing \
  --db-mode external \
  --database-url "postgresql://san_wa:<STRONG_POSTGRES_PASSWORD>@db.example.com:5432/san_whatsapp_api?sslmode=require" \
  --redis-mode external \
  --redis-url "rediss://:<STRONG_REDIS_PASSWORD>@redis.example.com:6379/2" \
  --non-interactive
```

`install.sh` automatically sets `COMPOSE_PROFILES=""` in `<APP_DIR>/shared/.env`, performs a TCP pre-flight check to each external endpoint, executes Drizzle migrations (`api` container), seeds your initial admin account, and runs `san-wa doctor` to verify both `SELECT 1` and Redis `PING` / `noeviction`.

---

## 5. Backups & Restores in External Database Mode

`sudo san-wa backup` and the daily `03:15 UTC` cron support both modes automatically:
- **Bundled mode:** executes `pg_dump -Fc` inside the `postgres` container.
- **External mode:** executes `pg_dump -Fc` directly against `DATABASE_URL` (using host `pg_dump` or an ephemeral `postgres:16-alpine` container). Ensure `pg_dump` / container client major version is `>= 16` or matches your external PostgreSQL server major version.

---

## 6. Switching Between Bundled and External Later

1. Create a fresh backup:
   ```bash
   # [Run on VPS as root / sudo]
   sudo san-wa backup
   ```
2. Stop the gateway containers (`waha`, `api`, `worker`, `dashboard`, `proxy`):
   ```bash
   # [Run on VPS as root / sudo]
   sudo san-wa down
   ```
3. Restore the latest `.dump` file into your target PostgreSQL database (`pg_restore --clean --if-exists --no-owner`).
4. Update `<APP_DIR>/shared/.env`:
   - Set `COMPOSE_PROFILES=""` (to disable bundled containers) or `COMPOSE_PROFILES=bundled-postgres,bundled-redis` (to enable them).
   - Update `DATABASE_URL` and `REDIS_URL`.
5. Update `/etc/san-wa/san-wa.conf` (`SAN_WA_DB_MODE` / `SAN_WA_REDIS_MODE`) and restart cleanly:
   ```bash
   # [Run on VPS as root / sudo]
   sudo san-wa boot
   sudo san-wa doctor
   ```
