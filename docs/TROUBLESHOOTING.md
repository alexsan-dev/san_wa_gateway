# Troubleshooting & Actionable Diagnostics: SAN WhatsApp Gateway

> Remediation index for every `[ERR_*]` diagnostic emitted by the installer (`install.sh`), the `npx` CLI, the API/worker processes, and GitHub Actions. Each diagnostic prints `[ERR_CODE]`, a `Fix:` hint, and a `Docs:` link to the matching section below.

---

## Installer & CLI

<a id="err-windows-unsupported"></a>
### `[ERR_WINDOWS_UNSUPPORTED]` Native Windows / non-Linux Execution Not Supported
- **Symptom:** `npx @alexsan-dev/san-wa-gateway` exits immediately on Windows or macOS.
- **Cause:** Live installation targets Debian/Ubuntu servers (`apt-get`, `systemd`, Docker Engine).
- **Fix:** Run the installer on your Linux server. To preview the rendered configuration locally (WSL2 on Windows), use `npx @alexsan-dev/san-wa-gateway --dry-run --domain wa.example.com --non-interactive`.

<a id="err-root-required"></a>
### `[ERR_ROOT_REQUIRED]` Installer Must Run as Root
- **Symptom:** `Live installation must run as root`.
- **Fix:** Re-run with `sudo`. If Node.js comes from nvm/fnm, preserve `PATH`:
  ```bash
  # [Run on VPS as root / sudo]
  sudo env "PATH=$PATH" npx @alexsan-dev/san-wa-gateway
  ```

<a id="err-installer-missing"></a>
### `[ERR_INSTALLER_MISSING]` Installer Script Not Found in the Package
- **Cause:** Corrupted or partial npm cache / tarball.
- **Fix:** `npx --yes @alexsan-dev/san-wa-gateway@latest`, or clone the repository and run `sudo ./install.sh`.

<a id="err-installer-launch"></a>
### `[ERR_INSTALLER_LAUNCH]` Could Not Launch `bash`
- **Fix:** Install `bash` (`apt-get install -y bash`) and make sure it is in `PATH`.

<a id="err-install-failed"></a>
### `[ERR_INSTALL_FAILED]` Installer Rejected an Option or Missing File
- **Symptom:** `[install] ERROR: ...` (unknown option, invalid `--domain`, missing `--database-url`, missing template, etc.).
- **Fix:** Run `./install.sh --help`, correct the reported flag, and retry. Full flag reference: [INSTALL.md](./INSTALL.md).

<a id="err-unsupported-distro"></a>
### `[ERR_UNSUPPORTED_DISTRO]` `apt-get` Not Available
- **Cause:** The server is not Debian/Ubuntu.
- **Fix:** Use Ubuntu 22.04/24.04 or Debian 12, or install Docker manually and follow [INFRA.md](./INFRA.md).

<a id="err-docker-missing"></a>
### `[ERR_DOCKER_MISSING]` Docker Engine or Compose v2 Plugin Missing
- **Fix:** Install Docker Engine from <https://docs.docker.com/engine/install/> (or re-run the installer without `--no-install-docker`), then:
  ```bash
  # [Run on VPS as root / sudo]
  apt-get install -y docker-compose-plugin && docker compose version
  ```

<a id="err-external-service-unreachable"></a>
### `[ERR_EXTERNAL_SERVICE_UNREACHABLE]` External PostgreSQL / Redis Not Reachable
- **Cause:** Wrong host/port in `--database-url` / `--redis-url`, firewall, or `pg_hba.conf` restrictions.
- **Fix:** Test connectivity from the VPS (`timeout 5 bash -c '</dev/tcp/<host>/<port>'`), open the firewall, and follow [EXTERNAL_SERVICES.md](./EXTERNAL_SERVICES.md).

<a id="err-node-version"></a>
### `[ERR_NODE_VERSION]` Unsupported Node.js Version
- **Cause:** Node.js is older than the version in `package.json#engines` (API/dashboard need Node 22; the `npx` wrapper needs Node 18+).
- **Fix:** `nvm install 22 && nvm use 22`, verify with `node -v`.

---

## Environment & External Services

<a id="err-env-missing"></a>
### `[ERR_ENV_MISSING]` Missing Environment Configuration
- **Symptom:** The API refuses to start or CI reports `shared/.env missing on VPS`.
- **Fix:** Production: re-run `sudo ./install.sh` (it renders `<APP_DIR>/shared/.env`). Local development:
  ```bash
  cp .env.example .env
  ```
  Variable reference: [INSTALL.md](./INSTALL.md).

<a id="err-postgres-unconfigured"></a>
### `[ERR_POSTGRES_UNCONFIGURED]` PostgreSQL Not Configured or Unreachable
- **Symptom:** `ECONNREFUSED`, authentication failure, or empty `DATABASE_URL`.
- **Fix:**
  ```bash
  psql "$DATABASE_URL" -c "SELECT 1;"
  sudo san-wa doctor
  ```
  Bundled PostgreSQL: `sudo san-wa logs postgres 200`. External: see [EXTERNAL_SERVICES.md](./EXTERNAL_SERVICES.md).

<a id="err-redis-unconfigured"></a>
### `[ERR_REDIS_UNCONFIGURED]` Redis Not Configured or Eviction Policy Unsafe
- **Cause:** `REDIS_URL` unreachable, or `maxmemory-policy` is not `noeviction` (required by BullMQ queues and locks).
- **Fix:** `redis-cli -u "$REDIS_URL" CONFIG GET maxmemory-policy` must report `noeviction`; see [EXTERNAL_SERVICES.md](./EXTERNAL_SERVICES.md).

<a id="err-redis-auth"></a>
### `[ERR_REDIS_AUTH]` Redis Authentication Required (`NOAUTH` / `WRONGPASS`)
- **Cause:** Bundled Redis has `REDIS_PASSWORD` enabled via `--requirepass`, or `REDIS_URL` does not match `REDIS_PASSWORD`.
- **Fix:** Ensure `REDIS_URL=redis://:<REDIS_PASSWORD>@redis:6379/2` matches `REDIS_PASSWORD` in `<APP_DIR>/shared/.env`, then run `sudo san-wa restart` and `sudo san-wa doctor`. (Older `san-wa doctor` builds ran probes from `/app` instead of `-w /app/apps/api`, producing false `ERR_MODULE_NOT_FOUND: pg` errors; upgrade `san-wa` to fix.)

<a id="err-insecure-prod-defaults"></a>
### `[ERR_INSECURE_PROD_DEFAULTS]` Development Default Secrets Rejected in Production
- **Cause:** `NODE_ENV=production` refuses to boot with default development values for `WAHA_API_KEY`, `WAHA_WEBHOOK_SECRET`, `ADMIN_SEED_PASSWORD`, or `ENCRYPTION_KEY`.
- **Fix:** Generate unique secrets in `<APP_DIR>/shared/.env` (or run `sudo ./install.sh --reset-env`), then restart the stack with `sudo san-wa restart`.

<a id="err-tls"></a>
### `[ERR_TLS]` TLS Certificate Not Issued
- **Symptom:** Browser TLS warning or `NXDOMAIN` during Let's Encrypt issuance.
- **Fix:** Check DNS (`dig +short wa.example.com`), open TCP 80/443, then `sudo certbot --nginx -d wa.example.com --redirect`. See [RUNBOOKS.md](./RUNBOOKS.md).

---

## API, Worker & Database Processes

<a id="err-port-in-use"></a>
### `[ERR_PORT_IN_USE]` Network Port Already Bound
- **Symptom:** `EADDRINUSE` on API startup.
- **Fix:** `ss -tulpn | grep <PORT>`, stop the conflicting process or change `API_PORT` in `.env`, restart.

<a id="err-api-startup"></a>
### `[ERR_API_STARTUP]` API Failed to Start
- **Fix:** Check `sudo san-wa logs api 200`, validate `DATABASE_URL`, `REDIS_URL` and required keys, and run `sudo san-wa doctor`.

<a id="err-worker-startup"></a>
### `[ERR_WORKER_STARTUP]` Worker Failed to Start
- **Fix:** Same checks as the API; Redis must use `noeviction`. Logs: `sudo san-wa logs`.

<a id="err-db-migrate"></a>
### `[ERR_DB_MIGRATE]` Database Migrations Failed
- **Fix:** Confirm PostgreSQL is reachable and the DB user can create tables, then `sudo san-wa doctor`. After a bad upgrade, roll back with `sudo san-wa rollback` ([RUNBOOKS.md](./RUNBOOKS.md), runbook #01).

<a id="err-db-seed"></a>
### `[ERR_DB_SEED]` Initial Admin Seeding Failed
- **Fix:** Apply migrations first, set `ADMIN_SEED_EMAIL` / `ADMIN_SEED_PASSWORD` in `.env`, then `sudo san-wa seed`.

<a id="err-admin-reset"></a>
### `[ERR_ADMIN_RESET]` Admin Password Reset Failed
- **Fix:** Use an existing admin email and a strong password: `sudo san-wa reset-password --email <admin-email> --disable-2fa`.

---

## CI/CD, Publishing & Production

<a id="err-ci-missing-secret"></a>
### `[ERR_CI_MISSING_SECRET]` Missing GitHub Actions Secret
- **Fix:** Add `VPS_HOST`, `VPS_USER`, `VPS_DOMAIN`, `VPS_SSH_KEY` under **Settings -> Secrets and variables -> Actions**. Deployment is optional: see [CICD_OPTIONAL.md](./CICD_OPTIONAL.md).

<a id="err-vps-cli-missing"></a>
### `[ERR_VPS_CLI_MISSING]` `san-wa` CLI Not Installed on the VPS
- **Fix:** Run `sudo ./install.sh` on the server, or `./infra/scripts/provision-vps.sh`.

<a id="err-deploy-invalid-dir"></a>
### `[ERR_DEPLOY_INVALID_DIR]` Invalid Remote App Directory
- **Fix:** `sudo san-wa app-dir` on the VPS must print an absolute path without `.` or `..` segments.

<a id="err-existing-volumes"></a>
### `[ERR_EXISTING_VOLUMES]` Existing PostgreSQL Volume Without Matching Secrets
- **Cause:** A Docker volume from a previous installation exists, but `<APP_DIR>/shared/.env` is missing because `--app-dir` points to a new/empty directory.
- **Fix:** Locate the old secrets with `sudo find /opt /home -maxdepth 5 -path '*/shared/.env' 2>/dev/null`, then re-run `sudo ./install.sh --app-dir <parent-of-shared> ...`. Do **not** use `--reset-env` alone: the new PostgreSQL password would no longer match the existing data volume.
- **Docs:** [INSTALL.md § 1](./INSTALL.md#1-quick-decision-matrix).

<a id="err-healthcheck-failed"></a>
### `[ERR_HEALTHCHECK_FAILED]` Production Healthcheck Failed After Deploy
- **Fix:** `sudo san-wa logs api 200`, then `sudo san-wa rollback` (target `< 30s`). See [RUNBOOKS.md](./RUNBOOKS.md).

<a id="err-npm-oidc-publish"></a>
### `[ERR_NPM_OIDC_PUBLISH]` npm Publishing Auth Not Configured
- **Cause:** No Trusted Publisher and no `NPM_TOKEN`; or missing `id-token: write`; or workflow filename mismatch on npmjs.com.
- **Fix:** Configure Trusted Publishing for `publish-npm.yml` (set `vars.NPM_TRUSTED_PUBLISHER=true` on forks), or provide `secrets.NPM_TOKEN`, or run with `dry_run=true`.

<a id="err-npm-tag-mismatch"></a>
### `[ERR_NPM_TAG_MISMATCH]` Git Tag Does Not Match `package.json` Version
- **Fix:** Bump `package.json` to the tag version (or retag), then re-run the release.

<a id="err-ghcr-images-pending"></a>
### `[ERR_GHCR_IMAGES_PENDING]` GHCR Container Images Not Yet Published for Release Tag
- **Cause:** `publish-npm.yml` waits for both `ghcr.io/alexsan-dev/san-wa-api:v<version>` and `ghcr.io/alexsan-dev/san-wa-dashboard:v<version>` before publishing to npm so `npx @alexsan-dev/san-wa-gateway@latest` never resolves ahead of its matching container images. The `release-images.yml` workflow failed, was cancelled, or timed out before both manifests appeared.
- **Fix:** Inspect and re-run `.github/workflows/release-images.yml` for the release tag until both multi-arch images succeed, then re-run **Publish npm Package**. For emergency CLI-only releases, trigger `publish-npm.yml` via `workflow_dispatch` with `skip_ghcr_wait=true`.
