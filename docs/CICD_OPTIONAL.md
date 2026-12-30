# Optional CI/CD & Remote Push Automation (`docs/CICD_OPTIONAL.md`)

> **Strictly Optional:** Standard single-server production does **not** require GitHub Actions or remote SSH push automation — use `sudo ./install.sh` and `sudo san-wa update` directly on the server ([docs/INSTALL.md](./INSTALL.md)).  
> Use this guide only if you maintain a custom fork and want **automated git-push deployments** from GitHub Actions or manual rsync pushes from your workstation.

---

## 1. Included GitHub Actions Workflows

| Workflow File | Trigger | Purpose | Fork Safe? |
| :--- | :--- | :--- | :--- |
| [`.github/workflows/release-images.yml`](../.github/workflows/release-images.yml) | Push to `main`, `v*` tag, manual | Builds multi-arch (`linux/amd64`, `linux/arm64`) `san-wa-api` and `san-wa-dashboard` images (`NEXT_PUBLIC_API_URL=""`) and pushes to GHCR | Yes (publishes to the fork owner's lowercase GHCR namespace) |
| [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) | Pull Requests, Push to `main`, manual | Runs full `quality_gate` (lint, typecheck, fitness, `install.sh --dry-run`, `verify-npm-package`, Compose profile config, Vitest suite against PG+Redis) + **optional** `deploy_vps` job | Yes (`deploy_vps` automatically skips when VPS secrets are absent) |
| [`.github/workflows/publish-npm.yml`](../.github/workflows/publish-npm.yml) | GitHub Release published, `v*` tag, manual | Verifies package integrity, packs & smoke-tests CLI tarball, publishes `@alexsan-dev/san-wa-gateway` to npm via keyless Trusted Publishing (OIDC) or optional `NPM_TOKEN` fallback, and ensures a GitHub Release exists from `CHANGELOG.md` on tag/manual runs (supports `dry_run`, `dist_tag`, `ignore_skip_actions`) | Yes (automatically skips on forks unless `NPM_TRUSTED_PUBLISHER=true` or `NPM_TOKEN` is set) |

### Pausing Workflows (`SKIP_ACTIONS`)

To prevent pushes from triggering CI checks, GHCR image builds, npm publishing, or VPS deployments while testing manually:

1. In your GitHub repository, open **Settings -> Secrets and variables -> Actions**.
2. Add a repository **Secret** (or **Variable**) named `SKIP_ACTIONS` with value `true` (truthy values: `true`, `1`, or `yes`).
3. All three workflows ([`deploy.yml`](../.github/workflows/deploy.yml), [`release-images.yml`](../.github/workflows/release-images.yml), and [`publish-npm.yml`](../.github/workflows/publish-npm.yml)) inspect `SKIP_ACTIONS` in an initial `gate` job and skip all downstream jobs when enabled.
4. Delete `SKIP_ACTIONS` (or set it to `false`) whenever you want CI, GHCR builds, npm publishing, and optional VPS deployment to resume.

> **Note:** While `SKIP_ACTIONS=true` pauses GHCR image publishing, direct server installations via either `sudo npx @alexsan-dev/san-wa-gateway --build-local` or `sudo ./install.sh --build-local` still build containers cleanly from source.

---

## 2. Explicit Prerequisites Before Using `provision-vps.sh`

Unlike `./install.sh` (which runs directly on the VPS), `provision-vps.sh` connects over SSH from your **local workstation** to configure a remote VPS. You **must** authorize your SSH public keys on the VPS first — SSH keys do **not** appear on a fresh server automatically.

### Step A — Generate a Dedicated Deploy SSH Key (Local Workstation)

```bash
# [Run on local workstation]
ssh-keygen -t ed25519 -C "san-wa-deploy" -f ~/.ssh/san_wa_deploy
```

### Step B — Authorize Root & Deploy SSH Keys on the VPS

1. Ensure you can SSH into `root@your-vps.example.com` from your workstation (`ssh-copy-id -i ~/.ssh/id_ed25519.pub root@your-vps.example.com`, or copy your key via your VPS provider console).
2. Create the non-root deploy user (if not already present — or let `bootstrap-vps.sh` create it during `provision-vps.sh`, using your root SSH access for the first connection):
   ```bash
   # [Run on VPS as root / sudo]
   useradd --create-home --shell /bin/bash <deploy-user>   # skip if user already exists (e.g. CloudPanel vhost user)
   ```
   `provision-vps.sh` reads your public key (`~/.ssh/san_wa_deploy.pub`) over your root SSH session and installs it into `/home/<deploy-user>/.ssh/authorized_keys` cleanly.

---

## 3. Remote Provisioning & GitHub Secrets Setup

```bash
# [Run on local workstation]
# 1. Inspect plan without modifying remote server
./infra/scripts/provision-vps.sh \
  --host your-vps.example.com \
  --domain wa.example.com \
  --deploy-user <deploy-user> \
  --deploy-key ~/.ssh/san_wa_deploy \
  --dry-run

# 2. Provision remote host (add --skip-nginx for CloudPanel/Caddy/Traefik, --app-dir for custom vhost path)
./infra/scripts/provision-vps.sh \
  --host your-vps.example.com \
  --domain wa.example.com \
  --deploy-user <deploy-user> \
  --deploy-key ~/.ssh/san_wa_deploy \
  --admin-email admin@example.com \
  --install-docker \
  --tls-email admin@example.com

# 3. Verify passwordless wrapper access via non-root deploy user
ssh -i ~/.ssh/san_wa_deploy <deploy-user>@your-vps.example.com "sudo -n /usr/local/sbin/san-wa app-dir"
ssh -i ~/.ssh/san_wa_deploy <deploy-user>@your-vps.example.com "sudo -n /usr/local/sbin/san-wa doctor"

# 4. Upload GitHub Actions secrets (requires `gh auth login`)
./infra/scripts/setup-gh-secrets.sh \
  --host your-vps.example.com \
  --user <deploy-user> \
  --domain wa.example.com \
  --key ~/.ssh/san_wa_deploy
```

### GitHub Secrets Configured (`setup-gh-secrets.sh`)

| Secret | Value | Purpose |
| :--- | :--- | :--- |
| `VPS_HOST` | `your-vps.example.com` | Target VPS hostname or IP |
| `VPS_USER` | `<deploy-user>` | Restricted non-root SSH deploy user (`sudoers` allows explicit GHCR lifecycle commands only; `--build-local` requires root) |
| `VPS_PORT` | `22` | SSH port |
| `VPS_DOMAIN` | `wa.example.com` | Public HTTPS domain checked at `https://<VPS_DOMAIN>/health` |
| `VPS_SSH_KEY` | Private key contents | Contents of `~/.ssh/san_wa_deploy` |

---

## 4. Manual Remote Push Deploy (`./infra/scripts/deploy-vps.sh`)

When pushing local edits without waiting for GitHub Actions:

```bash
# [Run on local workstation]
# Configure VPS_HOST, VPS_USER, VPS_DOMAIN (or store in gitignored .env.deploy)
./infra/scripts/deploy-vps.sh deploy
./infra/scripts/deploy-vps.sh seed
./infra/scripts/deploy-vps.sh status
./infra/scripts/deploy-vps.sh doctor
./infra/scripts/deploy-vps.sh rollback
```

`deploy-vps.sh deploy` triggers `sudo san-wa update --tag <IMAGE_TAG>` using prebuilt GHCR images (never handing writable Compose manifests or `--build-local` to non-root `sudo`), verifies `https://<VPS_DOMAIN>/health`, and rolls back automatically on failure.

---

## 5. Automated npm Package Publishing (`@alexsan-dev/san-wa-gateway`)

### Option A — Automated Tag Releases via GitHub Actions

#### 1. npm Trusted Publishing (OIDC — Recommended, Zero Secrets)

1. Publish the initial version of the package once manually (`npm publish --access public`) so the package exists on [npmjs.com](https://www.npmjs.com).
2. Open your package **Publishing access** page on npmjs.com -> **Trusted Publisher** -> **GitHub Actions** and fill in:
   - **Organization or user:** `alexsan-dev` (or your fork owner)
   - **Repository:** `san_wa_gateway` (or your fork name)
   - **Workflow filename:** `publish-npm.yml`
   - **Environment name:** *(leave blank)*
3. [`.github/workflows/publish-npm.yml`](../.github/workflows/publish-npm.yml) runs on **Node.js 24** (`npm >= 11.5.1`) with `id-token: write`, omits `NODE_AUTH_TOKEN` / `registry-url` in OIDC mode so `npm` performs native OIDC token exchange, and publishes with cryptographic `--provenance`.
4. **Forks:** on `alexsan-dev/san_wa_gateway`, OIDC Trusted Publishing is enabled automatically when `NPM_TOKEN` is absent. On community forks, set the repository variable **`NPM_TRUSTED_PUBLISHER=true`** under **Settings -> Secrets and variables -> Actions -> Variables** (or configure the optional **`NPM_TOKEN`** fallback secret).

#### 2. Optional Fallback (`NPM_TOKEN` Secret)

If you prefer token-based CI publishing instead of OIDC:

1. Generate an npm Granular Access Token with **Read and write** permission for `@alexsan-dev/san-wa-gateway` (+ **Bypass 2FA** for CI) on [npmjs.com](https://www.npmjs.com).
2. Add it as a GitHub repository secret named **`NPM_TOKEN`** under **Settings -> Secrets and variables -> Actions**.

#### 3. Triggering a Release

Choose either of these two flows (ensure `SKIP_ACTIONS` is disabled, or pass `ignore_skip_actions=true` on manual `workflow_dispatch`):

- **Option 1 - Via GitHub Releases UI (Recommended):**
  1. Bump the version across the repository (`package.json`, workspace packages, `infra/vps/san-wa`, `apps/api/src/application/system/release-notes.ts`) and push to `main`.
  2. Open **Releases -> Draft a new release** on GitHub, choose or create tag `vX.Y.Z` matching `package.json`, and click **Publish release** -> automatically publishes `@alexsan-dev/san-wa-gateway@X.Y.Z` to npm.
- **Option 2 - Via Git tag push:**
  Push a matching SemVer tag (`vX.Y.Z` matching `package.json` without `v`) -> publishes `@alexsan-dev/san-wa-gateway@X.Y.Z` to npm **and** automatically creates the GitHub Release `vX.Y.Z` using the matching `CHANGELOG.md` section.

```bash
# [Run on local workstation]
git tag -a v0.2.1 -m "Release v0.2.1"
git push origin main --follow-tags
```

- **Pre-releases:** GitHub pre-releases or SemVer pre-release versions containing `-` (such as `0.3.0-rc.1`) automatically publish under the npm `next` dist-tag instead of `latest`.
- **Manual `workflow_dispatch` inputs:**
  - `dry_run` (`false`): validate everything and run `npm publish --dry-run` without publishing.
  - `dist_tag` (`latest`): target npm dist-tag (for example `latest` or `next`).
  - `ignore_skip_actions` (`false`): run this workflow even while `SKIP_ACTIONS` is enabled.

### Option B — Local Automated Release Script (`release-npm.sh`)

```bash
# [Run on local workstation]
# Full dry-run (runs build, lint, typecheck, fitness, unit tests, tarball smoke tests, and npm publish --dry-run)
./infra/scripts/release-npm.sh --dry-run

# Verify tarball contents & version sync only
pnpm run verify:npm

# Publish current version (requires `npm login` first)
pnpm run release:npm

# Bump version across all packages + CLI + API metadata, verify everything, publish, and tag
pnpm run release:patch
pnpm run release:minor
pnpm run release:major
```
