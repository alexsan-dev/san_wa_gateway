# Day-2 Operations & Server Maintenance (`docs/OPERATIONS.md`)

> Once SAN WhatsApp Gateway is installed, all routine maintenance is performed through `/usr/local/sbin/san-wa` directly on the server — similar to managing Mailcow or Traccar.

---

## 1. Unified CLI Reference (`san-wa`)

| Command | Summary | Destructive? |
| :--- | :--- | :--- |
| `sudo san-wa status` | Prints active config, releases, Docker containers, and `/health` status | No |
| `sudo san-wa doctor` | Audits permissions (`600`/`640`/`750`), CLI version drift, disk usage, PostgreSQL `SELECT 1`, Redis `noeviction`, and `/health` | No |
| `san-wa check-update` | Checks GitHub Releases for a newer version (honors `SAN_WA_NO_UPDATE_CHECK=1`) | No |
| `sudo san-wa logs [service] [lines]` | Tails logs from `api`, `worker`, `dashboard`, `waha`, `postgres`, `redis`, or `proxy` | No |
| `sudo san-wa restart [service]` | Recreates one container or the entire stack while reloading `<APP_DIR>/shared/.env` | Brief restart |
| `sudo san-wa up [release] [--build-local]` | Pulls/builds containers, migrates PostgreSQL, starts stack, verifies `/health`, flips `current` | Rolling update |
| `sudo san-wa update [--tag <tag>] [--build-local]` | Runs `backup` (bundled PG), fetches updated release, migrates, healthchecks, and auto-rolls back on error | Rolling update |
| `sudo san-wa rollback [release\|tag]` | Reverts `<APP_DIR>/current` to the previous release (or specified release/GHCR tag) in `< 30s` | Brief restart |
| `sudo san-wa down` / `stop` | Stops all containers while preserving releases and Docker volumes (`pg_data`, `redis_data`, `waha_sessions`) | Stops traffic |
| `sudo san-wa boot` | Starts the currently linked release (invoked automatically by `systemd` at host reboot) | No |
| `sudo san-wa backup` | Writes compressed PostgreSQL dump (`pg_dump -Fc`) + `.sha256` checksum and prunes old backups (`7d`) | No |
| `sudo san-wa restore <dump> [--yes]` | Verifies checksum, restores database dump, runs Drizzle migrations, and restarts stack | Overwrites DB |
| `sudo san-wa seed [release]` | Idempotently creates the initial admin user if no admin exists yet | No |
| `sudo san-wa reset-password [--email E] [--password-stdin] [--disable-2fa]` | Break-glass password reset and optional 2FA recovery via prompt or stdin (CLI `--password` disabled) | Resets credentials |
| `sudo san-wa whats-new` | Prints CLI version, active release, GHCR tag, update notice, and recent `CHANGELOG.md` notes | No |
| `sudo san-wa mount-vhost [--vhost-user U] [--domain D] [--app-dir P]` | Mounts gateway directory layout into a target vhost directory and updates `/etc/san-wa/san-wa.conf` | Safe |
| `sudo san-wa unmount-vhost [--yes]` | Stops containers and removes `current` symlink without deleting user files or databases | Stops traffic |
| `sudo san-wa uninstall [--purge-data] [--yes]` | Removes `systemd`, `cron`, `sudoers`, `/etc/san-wa`, CLI binary (adds volumes/secrets wipe only with `--purge-data`) | Removes service |

---

### Privilege Separation (`root:root` Releases & Non-Root `sudo`)

To prevent privilege escalation from a CI/CD or deploy user (`<deploy-user>`) to `root`:
- `<APP_DIR>/releases`, `<APP_DIR>/shared`, `<APP_DIR>/shared/.env`, `<APP_DIR>/backups`, and the `current` symlink are owned by `root:root` (`0750` directories, `0600` secrets/backups).
- `/etc/sudoers.d/san-wa` grants `<deploy-user>` only explicit read/lifecycle subcommands and `update --tag <tag>` for pulling verified GHCR images (no arbitrary `up *` or `rollback *` wildcards).
- `--build-local` is **blocked when invoked via non-root `sudo`**; run local source builds directly as `root` (`sudo ./install.sh --build-local` or root shell `san-wa update --build-local`).

### Upgrading Production (`sudo san-wa update` or `install.sh --upgrade`)

To upgrade an existing installation and refresh host rules (`san-wa` CLI, `systemd`, `cron`, `logrotate`, `sudoers`) in one step, re-run the interactive wizard or pass `--upgrade`:

```bash
# [Run on VPS as root / sudo]
sudo npx @alexsan-dev/san-wa-gateway@latest --upgrade
# Or interactively (detects existing install & latest GitHub Release):
sudo npx @alexsan-dev/san-wa-gateway@latest
```

To check if a newer release is available without modifying anything:

```bash
san-wa check-update
```

When run directly as `root`, `sudo san-wa update` also refreshes `/usr/local/sbin/san-wa` (and `/etc/logrotate.d/san-wa-backup`) atomically after the healthcheck passes.

### Using Prebuilt Multi-Arch GHCR Images (Default)

```bash
# [Run on VPS as root / sudo]
cd /opt/san-wa-src && git pull
sudo san-wa update
```

You can pin a specific release tag (for example `v0.2.0`):

```bash
# [Run on VPS as root / sudo]
sudo san-wa update --tag v0.2.0
```

### Building Locally from Source (`--build-local`)

If you customized code on your fork or cannot pull GHCR images:

```bash
# [Run on VPS as root / sudo]
cd /opt/san-wa-src && git pull
sudo san-wa update --build-local
```

During `san-wa update`:
1. If PostgreSQL is bundled, a pre-upgrade `pg_dump` backup is taken automatically.
2. The new release is staged under `<APP_DIR>/releases/<RELEASE_ID>`.
3. Images are pulled (or built with `infra/docker-compose.build.yml`) and Drizzle migrations apply cleanly.
4. `http://127.0.0.1:<PROXY_PORT>/health` is verified for readiness.
5. On failure, `san-wa` automatically rolls back to the prior release.

---

## 2b. Enabling or Disabling the Optional Public Landing Page (Hosted Server)

The public landing page is **disabled by default (`ENABLE_LANDING_PAGE=false`)** so existing installations continue opening `/login` and the administrator console directly at `/`. You can enable or disable it at runtime on an already-hosted server with zero reinstall, zero database migration, and zero interruption to WhatsApp sessions:

1. **Upgrade to `v0.4.0` or later:**
   ```bash
   # [Run on VPS as root / sudo]
   sudo npx @alexsan-dev/san-wa-gateway@latest --upgrade
   # Or, if already on the latest CLI:
   sudo san-wa update --tag v0.4.0
   ```
2. **Toggle `ENABLE_LANDING_PAGE` in `<APP_DIR>/shared/.env` (preserving `root:root 600`):**
   ```bash
   # [Run on VPS as root / sudo]
   APP_DIR="$(sudo san-wa app-dir)"
   if grep -q '^ENABLE_LANDING_PAGE=' "${APP_DIR}/shared/.env"; then
     sed -i 's/^ENABLE_LANDING_PAGE=.*/ENABLE_LANDING_PAGE=true/' "${APP_DIR}/shared/.env"
   else
     printf '\nENABLE_LANDING_PAGE=true\n' >> "${APP_DIR}/shared/.env"
   fi
   chown root:root "${APP_DIR}/shared/.env" && chmod 600 "${APP_DIR}/shared/.env"
   ```
   *(Optional: also record `SAN_WA_LANDING_PAGE="true"` in `/etc/san-wa/san-wa.conf` to match fresh installer config.)*
3. **Reload only the dashboard container:**
   ```bash
   # [Run on VPS as root / sudo]
   sudo san-wa restart dashboard
   ```
4. **Verify routes:**
   - `https://wa.example.com/` renders the public open-source landing page.
   - `https://wa.example.com/login` opens the administrator sign-in screen (with a link back to `/`).
   - `https://wa.example.com/dashboard` serves the authenticated overview console.

To revert back to the direct login/console behavior at any time, replace `ENABLE_LANDING_PAGE=true` with `ENABLE_LANDING_PAGE=false` and run `sudo san-wa restart dashboard`.

---

## 3. Break-Glass Admin Password & 2FA Recovery

If you lose both your administrator password and all 8 TOTP 2FA recovery codes:

```bash
# [Run on VPS as root / sudo]
sudo san-wa reset-password --email admin@example.com --disable-2fa
```

This hashes the new password with `Argon2id`, clears `totpEnabled`, resets `passwordChangedAt`, and revokes all active dashboard sessions for that user so you can log in safely and re-enroll a new Authenticator device in `/settings`.

---

## 4. Backups, Retention & Restoration Proof

Automated daily backups run at `03:15 UTC` via `/etc/cron.d/san-wa-backup` and save `.dump` + `.sha256` files under `<APP_DIR>/backups/postgres/` (default retention: `7` days). Log output in `/var/log/san-wa-backup.log` is rotated weekly via `/etc/logrotate.d/san-wa-backup` (8 compressed rotations, `0600 root:root`).

> **Bundled Redis authentication (`REDIS_PASSWORD`):** New installs automatically generate `REDIS_PASSWORD` and configure `redis://:<pw>@redis:6379/2` with `--requirepass`. Existing stacks without `REDIS_PASSWORD` continue to boot cleanly while `sudo san-wa doctor` emits a hardening warning until you set `REDIS_PASSWORD` and update `REDIS_URL` in `shared/.env`.

Verify backup integrity periodically on an ephemeral container without touching live data:

```bash
# [Run on VPS as root / sudo]
APP_DIR="$(sudo san-wa app-dir)"
ls -lh "${APP_DIR}/backups/postgres"
cd "${APP_DIR}/backups/postgres"
sha256sum -c <BACKUP_FILENAME>.dump.sha256

docker run -d --rm --name pg-restore-check \
  -e POSTGRES_USER=san_wa -e POSTGRES_PASSWORD=tmp -e POSTGRES_DB=san_whatsapp_api \
  postgres:16-alpine
sleep 3
docker exec -i pg-restore-check pg_restore -U san_wa -d san_whatsapp_api --clean --if-exists < "${APP_DIR}/backups/postgres/<BACKUP_FILENAME>.dump"
docker exec pg-restore-check psql -U san_wa -d san_whatsapp_api -c "SELECT count(*) FROM admin_users;"
docker rm -f pg-restore-check
```

To restore into live production:

```bash
# [Run on VPS as root / sudo]
sudo san-wa restore "${APP_DIR}/backups/postgres/<BACKUP_FILENAME>.dump"
```

---

## 5. Switching WhatsApp Driver (`WA_DRIVER`) in `< 30s`

Because SAN WhatsApp Gateway routes every outbound/inbound call through `WhatsAppProviderPort`, you can swap the WhatsApp engine without modifying connected apps, API keys, quotas, or Hybrid FSM flows:

1. Edit `<APP_DIR>/shared/.env` and set `WA_DRIVER` (currently `waha_gows` is active in production; `baileys` and `meta_cloud` are disabled fail-closed roadmap/beta placeholders returning `501 DRIVER_NOT_IMPLEMENTED`).
2. Reload `api` and `worker`:
   ```bash
   # [Run on VPS as root / sudo]
   sudo san-wa restart api
   sudo san-wa restart worker
   sudo san-wa status
   ```

---

## 6. Scaling from 1 WhatsApp Number to Multiple Numbers (WAHA Plus)

Core `devlikeapro/waha:gows` supports one WhatsApp session (`default`) per WAHA instance — multiple applications share that single WhatsApp number cleanly out of the box.

To connect **2 to 20 independent WhatsApp numbers** concurrently on the same server:
1. Update `WAHA_IMAGE` in `<APP_DIR>/shared/.env` to your licensed WAHA Plus image tag.
2. Recreate the stack:
   ```bash
   # [Run on VPS as root / sudo]
   sudo san-wa restart waha
   ```
3. In the Dashboard under **WhatsApp Sessions (`/sessions`)**, create additional sessions (leave the WAHA session identifier blank for auto-generation) and configure dedicated sticky ISP/residential proxy URLs per session.

---

## 7. Vhost Mounting & Clean Uninstallation

- **Move or bind into an existing panel vhost:**
  ```bash
  # [Run on VPS as root / sudo]
  sudo san-wa mount-vhost --vhost-user <vhost-user> --domain wa.example.com --app-dir /home/<vhost-user>/htdocs/wa.example.com
  ```
- **Detach vhost without deleting backups, releases, or volumes:**
  ```bash
  # [Run on VPS as root / sudo]
  sudo san-wa unmount-vhost
  ```
- **Uninstall host integration cleanly (keeps Docker data volumes unless `--purge-data` is added):**
  ```bash
  # [Run on VPS as root / sudo]
  sudo san-wa uninstall
  ```
