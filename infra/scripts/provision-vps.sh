#!/usr/bin/env bash
# SAN WhatsApp Gateway — Optional Remote CI/CD Provisioner (run from workstation).
# For direct server-first installation on the VPS itself, prefer: sudo ./install.sh
set -euo pipefail
IFS=$'\n\t'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ASSETS_DIR="${ROOT_DIR}/infra/vps"

HOST=""
ROOT_USER="root"
DEPLOY_USER="san-wa"
DOMAIN=""
SSH_PORT="22"
ROOT_KEY="${ROOT_KEY:-}"
DEPLOY_KEY="${DEPLOY_KEY:-}"
APP_DIR=""
PROXY_PORT="3000"
KEEP_RELEASES="5"
BACKUP_RETENTION_DAYS="7"
SKIP_NGINX=0
ENABLE_LANDING_PAGE="false"
TLS_EMAIL=""
INSTALL_DOCKER=0
DRY_RUN=0
RESET_ENV=0
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
REMOTE_TMP=""

log() { printf '[provision-vps] %s\n' "$*"; }
warn() { printf '[provision-vps] WARNING: %s\n' "$*" >&2; }
die() { printf '[provision-vps] ERROR: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage: provision-vps.sh --host <vps> --domain <domain> [OPTIONS]

Optional remote provisioning helper for GitHub Actions CI/CD setups.
Note: For direct single-server setup, SSH into your server and run `sudo ./install.sh`.

Options:
  --host <host>              Target VPS hostname or IP (e.g. your-vps.example.com)
  --domain <domain>          Public HTTPS domain (e.g. wa.example.com)
  --deploy-user <name>       SSH deploy user (default: san-wa)
  --root-user <name>         Admin SSH user (default: root)
  --port <port>              SSH port (default: 22)
  --deploy-key <path>        Private SSH deploy key (auto-detects ~/.ssh/id_ed25519)
  --root-key <path>          Private SSH root key (optional)
  --app-dir <path>           Target app directory (default: deploy user home)
  --proxy-port <port>        Loopback proxy port (default: 3000)
  --admin-email <email>      Initial admin email (default: admin@<domain>)
  --admin-password <pass>    Initial admin password (random generated if omitted)
  --skip-nginx               Skip Nginx setup (CloudPanel, Caddy, Traefik)
  --with-landing             Enable optional public landing page on / (console moves to /dashboard)
  --no-landing               Disable public landing page (default)
  --tls-email <email>        Issue Let's Encrypt certificate via Certbot
  --install-docker           Install Docker Engine if missing
  --reset-env                Regenerate shared/.env (creates .bak first)
  --dry-run                  Validate and preview plan without touching VPS
  -h, --help                 Show help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOST="${2:-}"; shift 2 ;;
    --root-user) ROOT_USER="${2:-}"; shift 2 ;;
    --deploy-user) DEPLOY_USER="${2:-}"; shift 2 ;;
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --port) SSH_PORT="${2:-}"; shift 2 ;;
    --root-key) ROOT_KEY="${2:-}"; shift 2 ;;
    --deploy-key) DEPLOY_KEY="${2:-}"; shift 2 ;;
    --app-dir) APP_DIR="${2:-}"; shift 2 ;;
    --proxy-port) PROXY_PORT="${2:-}"; shift 2 ;;
    --admin-email) ADMIN_EMAIL="${2:-}"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD="${2:-}"; shift 2 ;;
    --keep-releases) KEEP_RELEASES="${2:-}"; shift 2 ;;
    --backup-retention) BACKUP_RETENTION_DAYS="${2:-}"; shift 2 ;;
    --skip-nginx) SKIP_NGINX=1; shift ;;
    --with-landing) ENABLE_LANDING_PAGE="true"; shift ;;
    --no-landing) ENABLE_LANDING_PAGE="false"; shift ;;
    --tls-email) TLS_EMAIL="${2:-}"; shift 2 ;;
    --install-docker) INSTALL_DOCKER=1; shift ;;
    --reset-env) RESET_ENV=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown argument: $1" ;;
  esac
done

[[ -n "${HOST}" && -n "${DOMAIN}" ]] || { usage >&2; die "--host and --domain are required."; }
[[ "${DEPLOY_USER}" != "root" ]] || die "--deploy-user cannot be root."
[[ -n "${ADMIN_EMAIL}" ]] || ADMIN_EMAIL="admin@${DOMAIN}"

for required in ssh tar openssl; do
  command -v "${required}" >/dev/null 2>&1 || die "Required tool missing: ${required}"
done

if [[ -z "${DEPLOY_KEY}" ]]; then
  for candidate in "${HOME}/.ssh/id_ed25519" "${HOME}/.ssh/id_ecdsa" "${HOME}/.ssh/id_rsa"; do
    [[ -f "${candidate}" ]] && { DEPLOY_KEY="${candidate}"; break; }
  done
fi
[[ -n "${DEPLOY_KEY}" && -f "${DEPLOY_KEY}" ]] || die "Deploy SSH private key not found (--deploy-key)."
[[ -f "${DEPLOY_KEY}.pub" ]] || die "Public key missing: ${DEPLOY_KEY}.pub"

for asset in san-wa san-wa-deploy san-wa.service san-wa-backup.cron san-wa-backup.logrotate nginx-site.conf.template bootstrap-vps.sh; do
  [[ -f "${ASSETS_DIR}/${asset}" ]] || die "Missing asset: ${ASSETS_DIR}/${asset}"
done

if [[ -z "${ADMIN_PASSWORD}" ]]; then
  ADMIN_PASSWORD="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | cut -c1-24)"
fi
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
REDIS_PASSWORD="$(openssl rand -hex 24)"
WAHA_API_KEY="$(openssl rand -hex 24)"
WAHA_WEBHOOK_SECRET="$(openssl rand -hex 32)"
ENCRYPTION_KEY="$(openssl rand -hex 32)"
DATABASE_URL_VAL="postgres://san_wa:${POSTGRES_PASSWORD}@postgres:5432/san_whatsapp_api"
REDIS_URL_VAL="redis://:${REDIS_PASSWORD}@redis:6379/2"

render_env() {
  local output="$1"
  POSTGRES_PASSWORD="${POSTGRES_PASSWORD}" \
  REDIS_PASSWORD="${REDIS_PASSWORD}" \
  DATABASE_URL_VAL="${DATABASE_URL_VAL}" \
  REDIS_URL_VAL="${REDIS_URL_VAL}" \
  DOMAIN="${DOMAIN}" \
  PROXY_PORT="${PROXY_PORT}" \
  ENABLE_LANDING_PAGE="${ENABLE_LANDING_PAGE}" \
  WAHA_API_KEY="${WAHA_API_KEY}" \
  WAHA_WEBHOOK_SECRET="${WAHA_WEBHOOK_SECRET}" \
  ENCRYPTION_KEY="${ENCRYPTION_KEY}" \
  ADMIN_EMAIL="${ADMIN_EMAIL}" \
  ADMIN_PASSWORD="${ADMIN_PASSWORD}" \
  awk '
    function sub_lit(str, find, repl,   pos) {
      while ((pos = index(str, find)) > 0) {
        str = substr(str, 1, pos - 1) repl substr(str, pos + length(find))
      }
      return str
    }
    {
      line = $0
      line = sub_lit(line, "__COMPOSE_PROFILES__", "bundled-postgres,bundled-redis")
      line = sub_lit(line, "__POSTGRES_PASSWORD__", ENVIRON["POSTGRES_PASSWORD"])
      line = sub_lit(line, "__REDIS_PASSWORD__", ENVIRON["REDIS_PASSWORD"])
      line = sub_lit(line, "__DATABASE_URL__", ENVIRON["DATABASE_URL_VAL"])
      line = sub_lit(line, "__REDIS_URL__", ENVIRON["REDIS_URL_VAL"])
      line = sub_lit(line, "__DOMAIN__", ENVIRON["DOMAIN"])
      line = sub_lit(line, "__PROXY_PORT__", ENVIRON["PROXY_PORT"])
      line = sub_lit(line, "__ENABLE_LANDING_PAGE__", ENVIRON["ENABLE_LANDING_PAGE"])
      line = sub_lit(line, "__WAHA_API_KEY__", ENVIRON["WAHA_API_KEY"])
      line = sub_lit(line, "__WAHA_WEBHOOK_SECRET__", ENVIRON["WAHA_WEBHOOK_SECRET"])
      line = sub_lit(line, "__ENCRYPTION_KEY__", ENVIRON["ENCRYPTION_KEY"])
      line = sub_lit(line, "__ADMIN_EMAIL__", ENVIRON["ADMIN_EMAIL"])
      line = sub_lit(line, "__ADMIN_PASSWORD__", ENVIRON["ADMIN_PASSWORD"])
      print line
    }
  ' "${ROOT_DIR}/.env.production.example" > "${output}"
  chmod 600 "${output}"
}

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/san-wa-provision.XXXXXX")"
REMOTE_PRIV=""
ROOT_SSH_OPTS=(-p "${SSH_PORT}" -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=30)
[[ -n "${ROOT_KEY}" ]] && ROOT_SSH_OPTS+=(-i "${ROOT_KEY}" -o IdentitiesOnly=yes)

cleanup() {
  if [[ -n "${REMOTE_TMP}" ]]; then
    ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" "${REMOTE_PRIV:+${REMOTE_PRIV} }rm -rf '${REMOTE_TMP}'" >/dev/null 2>&1 || true
  fi
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

cp "${ASSETS_DIR}/san-wa" "${ASSETS_DIR}/san-wa-deploy" "${ASSETS_DIR}/san-wa.service" \
  "${ASSETS_DIR}/san-wa-backup.cron" "${ASSETS_DIR}/san-wa-backup.logrotate" "${ASSETS_DIR}/nginx-site.conf.template" \
  "${ASSETS_DIR}/bootstrap-vps.sh" "${TMP_DIR}/"
cp "${DEPLOY_KEY}.pub" "${TMP_DIR}/deploy_key.pub"
render_env "${TMP_DIR}/production.env"

if [[ "${DRY_RUN}" -eq 1 ]]; then
  log "DRY RUN - no SSH connection made."
  sed -E 's/^(POSTGRES_PASSWORD|REDIS_PASSWORD|DATABASE_URL|REDIS_URL|WAHA_API_KEY|WAHA_WEBHOOK_SECRET|ENCRYPTION_KEY|ADMIN_SEED_PASSWORD)=.*$/\1=<redacted>/' "${TMP_DIR}/production.env"
  bash "${TMP_DIR}/bootstrap-vps.sh" --dry-run --deploy-user "${DEPLOY_USER}" --domain "${DOMAIN}" \
    --app-dir "${APP_DIR:-/home/${DEPLOY_USER}}" --proxy-port "${PROXY_PORT}" \
    --env-file "${TMP_DIR}/production.env" --deploy-pubkey "${TMP_DIR}/deploy_key.pub"
  exit 0
fi

log "Connecting via SSH to ${ROOT_USER}@${HOST}:${SSH_PORT}..."
ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" "true" >/dev/null || die "SSH connection failed."
REMOTE_UID="$(ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" 'id -u')"
if [[ "${REMOTE_UID}" != "0" ]]; then
  ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" 'sudo -n true' >/dev/null || die "Passwordless sudo required."
  REMOTE_PRIV="sudo -n"
fi

REMOTE_TMP="$(ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" "mktemp -d /tmp/san-wa-provision.XXXXXX")"
[[ -n "${REMOTE_TMP}" && "${REMOTE_TMP}" =~ ^/tmp/san-wa-provision\.[A-Za-z0-9]+$ ]] || die "Failed to create secure remote temp directory."
tar -C "${TMP_DIR}" -czf - . | ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" \
  "chmod 700 '${REMOTE_TMP}' && tar -xzf - -C '${REMOTE_TMP}'" || die "Asset upload failed."

remote_args=(
  --deploy-user "${DEPLOY_USER}" --domain "${DOMAIN}" --proxy-port "${PROXY_PORT}"
  --keep-releases "${KEEP_RELEASES}" --backup-retention "${BACKUP_RETENTION_DAYS}"
  --env-file "${REMOTE_TMP}/production.env" --deploy-pubkey "${REMOTE_TMP}/deploy_key.pub"
)
[[ -n "${APP_DIR}" ]] && remote_args+=(--app-dir "${APP_DIR}")
[[ "${SKIP_NGINX}" -eq 1 ]] && remote_args+=(--skip-nginx)
[[ -n "${TLS_EMAIL}" ]] && remote_args+=(--tls-email "${TLS_EMAIL}")
[[ "${INSTALL_DOCKER}" -eq 1 ]] && remote_args+=(--install-docker)
[[ "${RESET_ENV}" -eq 1 ]] && remote_args+=(--reset-env)
printf -v quoted_args '%q ' "${remote_args[@]}"

remote_cmd="bash '${REMOTE_TMP}/bootstrap-vps.sh' ${quoted_args}"
[[ -n "${REMOTE_PRIV}" ]] && remote_cmd="${REMOTE_PRIV} ${remote_cmd}"
ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" "${remote_cmd}"

log "Provisioning completed."
