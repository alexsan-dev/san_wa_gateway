#!/usr/bin/env bash
# SAN WhatsApp Gateway — Idempotent VPS Host Bootstrapper (used by optional CI/CD provisioner).
# For direct server-first installation on the VPS itself, run: sudo ./install.sh
set -euo pipefail
IFS=$'\n\t'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DEPLOY_USER="san-wa"
DOMAIN=""
APP_DIR=""
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
PROXY_PORT="3000"
KEEP_RELEASES="5"
BACKUP_RETENTION_DAYS="7"
SKIP_NGINX=0
ENABLE_LANDING_PAGE="false"
TLS_EMAIL=""
INSTALL_DOCKER=0
DRY_RUN=0
RESET_ENV=0
TLS_FAILED=0
TLS_ACTIVE=0
ENV_TEMPLATE="${SCRIPT_DIR}/../../.env.production.example"
ENV_SOURCE="${SCRIPT_DIR}/production.env"
DEPLOY_PUBKEY="${SCRIPT_DIR}/deploy_key.pub"
GENERATED_ENV_TMP=""
GENERATED_ADMIN_PASSWORD=""
AUTO_GENERATED_ENV=0

cleanup_tmp_env() {
  if [[ -n "${GENERATED_ENV_TMP}" && -f "${GENERATED_ENV_TMP}" ]]; then
    rm -f "${GENERATED_ENV_TMP}"
  fi
}
trap cleanup_tmp_env EXIT

log() { printf '[bootstrap-vps] %s\n' "$*"; }
warn() { printf '[bootstrap-vps] WARNING: %s\n' "$*" >&2; }
die() { printf '[bootstrap-vps] ERROR: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage: bootstrap-vps.sh --domain <domain> [OPTIONS]

Options:
  --deploy-user <name>       SSH deploy user (default: san-wa, cannot be root)
  --domain <domain>          Public HTTPS domain (e.g. wa.example.com)
  --app-dir <path>           Application directory (default: deploy user home or CloudPanel htdocs)
  --proxy-port <port>        Loopback proxy port (default: 3000)
  --admin-email <email>      Initial admin email (default: admin@<domain>)
  --admin-password <pass>    Initial admin password (random >= 12 chars generated if omitted)
  --keep-releases <n>        Releases retained on disk (default: 5)
  --backup-retention <days>  PostgreSQL backup retention days (default: 7)
  --skip-nginx               Skip Nginx setup (CloudPanel, Caddy, Traefik)
  --with-landing             Enable optional public landing page on / (console moves to /dashboard)
  --no-landing               Disable public landing page (default)
  --tls-email <email>        Issue Let's Encrypt certificate via Certbot
  --install-docker           Install Docker Engine + Compose v2 if missing
  --env-file <path>          Production .env file to install (default: production.env)
  --deploy-pubkey <path>     SSH public key to authorize for deploy user (default: deploy_key.pub)
  --reset-env                Replace shared/.env after taking a .bak backup
  --dry-run                  Validate inputs and print plan without modifying the server
  -h, --help                 Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --deploy-user) DEPLOY_USER="${2:-}"; shift 2 ;;
    --domain) DOMAIN="${2:-}"; shift 2 ;;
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
    --env-file) ENV_SOURCE="${2:-}"; shift 2 ;;
    --deploy-pubkey) DEPLOY_PUBKEY="${2:-}"; shift 2 ;;
    --reset-env) RESET_ENV=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown argument: $1" ;;
  esac
done

[[ -n "${DOMAIN}" ]] || { usage >&2; die "--domain is required."; }
[[ "${DEPLOY_USER}" =~ ^[a-z_][a-z0-9_-]*$ ]] || die "Invalid deploy user: ${DEPLOY_USER}"
[[ "${DEPLOY_USER}" != "root" ]] || die "Deploy user cannot be root."
[[ "${DOMAIN}" =~ ^[A-Za-z0-9.-]+$ ]] || die "Invalid domain: ${DOMAIN}"
[[ "${PROXY_PORT}" =~ ^[0-9]+$ ]] || die "--proxy-port must be numeric."
[[ "${KEEP_RELEASES}" =~ ^[0-9]+$ ]] || die "--keep-releases must be an integer."
[[ "${BACKUP_RETENTION_DAYS}" =~ ^[0-9]+$ ]] || die "--backup-retention must be an integer."
[[ -f "${SCRIPT_DIR}/san-wa" ]] || die "Missing CLI asset: ${SCRIPT_DIR}/san-wa"
[[ -f "${SCRIPT_DIR}/san-wa.service" ]] || die "Missing service unit: ${SCRIPT_DIR}/san-wa.service"
[[ -f "${SCRIPT_DIR}/san-wa-backup.cron" ]] || die "Missing cron file: ${SCRIPT_DIR}/san-wa-backup.cron"
[[ -f "${SCRIPT_DIR}/nginx-site.conf.template" ]] || die "Missing Nginx template: ${SCRIPT_DIR}/nginx-site.conf.template"

EMAIL_REGEX='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
[[ -n "${ADMIN_EMAIL}" ]] || ADMIN_EMAIL="admin@${DOMAIN}"
[[ "${ADMIN_EMAIL}" =~ ${EMAIL_REGEX} ]] || die "Invalid admin email: ${ADMIN_EMAIL}"
if [[ -n "${TLS_EMAIL}" && ! "${TLS_EMAIL}" =~ ${EMAIL_REGEX} ]]; then
  die "Invalid TLS email: ${TLS_EMAIL}"
fi
if [[ -n "${ADMIN_PASSWORD}" ]]; then
  (( ${#ADMIN_PASSWORD} >= 12 )) || die "--admin-password must be at least 12 characters."
fi

DEPLOY_HOME="$(getent passwd "${DEPLOY_USER}" 2>/dev/null | cut -d: -f6 || true)"
DEPLOY_HOME="${DEPLOY_HOME:-/home/${DEPLOY_USER}}"

detect_app_dir() {
  local home="$1" candidates=()
  if [[ -f /opt/san-wa/shared/.env ]]; then
    printf '%s\n' /opt/san-wa
    return
  fi
  if [[ -f "${home}/htdocs/${DOMAIN}/shared/.env" ]]; then
    printf '%s\n' "${home}/htdocs/${DOMAIN}"
    return
  fi
  if [[ -f "${home}/shared/.env" ]]; then
    printf '%s\n' "${home}"
    return
  fi
  mapfile -t candidates < <(find "${home}" -maxdepth 4 -type f -path '*/shared/.env' -printf '%h\n' 2>/dev/null | sed 's#/shared$##' | sort -u)
  if (( ${#candidates[@]} == 1 )); then
    printf '%s\n' "${candidates[0]}"
    return
  fi
  if (( ${#candidates[@]} > 1 )); then
    printf '[bootstrap-vps] ERROR: multiple app directories detected:\n' >&2
    printf '  %s\n' "${candidates[@]}" >&2
    printf '[bootstrap-vps] Re-run with --app-dir <path>.\n' >&2
    return 1
  fi
  printf '%s\n' /opt/san-wa
}

if [[ -z "${APP_DIR}" ]]; then
  APP_DIR="$(detect_app_dir "${DEPLOY_HOME}")" || exit 1
  log "Detected application directory: ${APP_DIR}"
fi
while [[ "${APP_DIR}" == */ && "${APP_DIR}" != "/" ]]; do
  APP_DIR="${APP_DIR%/}"
done
[[ "${APP_DIR}" = /* && "${APP_DIR}" != "/" ]] || die "Invalid --app-dir: ${APP_DIR}"

if [[ ( ! -f "${APP_DIR}/shared/.env" || "${RESET_ENV}" -eq 1 ) && ! -f "${ENV_SOURCE}" ]]; then
  [[ -f "${ENV_TEMPLATE}" ]] || die "Missing template ${ENV_TEMPLATE} and secrets source ${ENV_SOURCE}."
  AUTO_GENERATED_ENV=1
fi

if [[ "${DRY_RUN}" -eq 1 ]]; then
  cat <<EOF
[bootstrap-vps] DRY RUN - no changes applied.
  Deploy user   : ${DEPLOY_USER}
  Domain        : ${DOMAIN}
  APP_DIR       : ${APP_DIR}
  Proxy port    : ${PROXY_PORT}
  Admin email   : ${ADMIN_EMAIL}
  Keep releases : ${KEEP_RELEASES}
  Nginx         : $([[ "${SKIP_NGINX}" -eq 1 ]] && echo "skipped" || echo "enabled")
  Certbot TLS   : ${TLS_EMAIL:-disabled}
EOF
  exit 0
fi

[[ "${EUID}" -eq 0 ]] || die "Must run as root (or via sudo)."
command -v apt-get >/dev/null 2>&1 || die "Unsupported distribution: apt-get is required."

install_packages() {
  log "Installing packages: $*"
  DEBIAN_FRONTEND=noninteractive apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"
}

for required in curl sudo openssl tar ca-certificates; do
  command -v "${required}" >/dev/null 2>&1 || install_packages "${required}"
done

if ! command -v docker >/dev/null 2>&1; then
  if [[ "${INSTALL_DOCKER}" -eq 1 ]]; then
    log "Installing Docker Engine..."
    docker_tmp="$(mktemp "${TMPDIR:-/tmp}/san-wa-get-docker.XXXXXX.sh")"
    chmod 0700 "${docker_tmp}"
    curl -fsSL https://get.docker.com -o "${docker_tmp}"
    sh "${docker_tmp}" || { rm -f "${docker_tmp}"; die "Docker Engine installation failed."; }
    rm -f "${docker_tmp}"
  else
    die "Docker is missing (pass --install-docker or install manually)."
  fi
fi
docker compose version >/dev/null 2>&1 || install_packages docker-compose-plugin
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 plugin unavailable."
command -v systemctl >/dev/null 2>&1 && systemctl enable --now docker >/dev/null 2>&1 || true

if ! id -u "${DEPLOY_USER}" >/dev/null 2>&1; then
  log "Creating deploy user ${DEPLOY_USER}..."
  useradd --create-home --shell /bin/bash "${DEPLOY_USER}"
fi
DEPLOY_GROUP="$(id -gn "${DEPLOY_USER}")"
DEPLOY_HOME="$(getent passwd "${DEPLOY_USER}" | cut -d: -f6)"

log "Preparing layout: ${APP_DIR}"
install -d -m 0750 -o root -g root "${APP_DIR}"
install -d -m 0750 -o root -g root "${APP_DIR}/releases"
install -d -m 0700 -o root -g root \
  "${APP_DIR}/shared" "${APP_DIR}/backups" "${APP_DIR}/backups/postgres"

if [[ -f "${DEPLOY_PUBKEY}" ]]; then
  log "Installing SSH public key for ${DEPLOY_USER}..."
  install -d -m 0700 -o "${DEPLOY_USER}" -g "${DEPLOY_GROUP}" "${DEPLOY_HOME}/.ssh"
  touch "${DEPLOY_HOME}/.ssh/authorized_keys"
  chown "${DEPLOY_USER}:${DEPLOY_GROUP}" "${DEPLOY_HOME}/.ssh/authorized_keys"
  chmod 600 "${DEPLOY_HOME}/.ssh/authorized_keys"
  deploy_key="$(head -n 1 "${DEPLOY_PUBKEY}")"
  if ! grep -qxF "${deploy_key}" "${DEPLOY_HOME}/.ssh/authorized_keys"; then
    printf '%s\n' "${deploy_key}" >> "${DEPLOY_HOME}/.ssh/authorized_keys"
  fi
fi

if [[ -f "${APP_DIR}/shared/.env" && "${RESET_ENV}" -eq 0 ]]; then
  log "Preserving existing secrets: ${APP_DIR}/shared/.env"
  chown root:root "${APP_DIR}/shared/.env"
  chmod 600 "${APP_DIR}/shared/.env"
else
  if [[ "${AUTO_GENERATED_ENV}" -eq 1 ]]; then
    log "Generating secrets from .env.production.example..."
    [[ -n "${ADMIN_PASSWORD}" ]] || ADMIN_PASSWORD="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | cut -c1-24)"
    POSTGRES_PASSWORD="$(openssl rand -hex 24)"
    REDIS_PASSWORD="$(openssl rand -hex 24)"
    WAHA_API_KEY="$(openssl rand -hex 24)"
    WAHA_WEBHOOK_SECRET="$(openssl rand -hex 32)"
    ENCRYPTION_KEY="$(openssl rand -hex 32)"
    DATABASE_URL_VAL="postgres://san_wa:${POSTGRES_PASSWORD}@postgres:5432/san_whatsapp_api"
    REDIS_URL_VAL="redis://:${REDIS_PASSWORD}@redis:6379/2"
    GENERATED_ENV_TMP="$(mktemp "${TMPDIR:-/tmp}/san-wa-env.XXXXXX")"
    COMPOSE_PROFILES_VAL="bundled-postgres,bundled-redis" \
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
        line = sub_lit(line, "__COMPOSE_PROFILES__", ENVIRON["COMPOSE_PROFILES_VAL"])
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
    ' "${ENV_TEMPLATE}" > "${GENERATED_ENV_TMP}"
    ENV_SOURCE="${GENERATED_ENV_TMP}"
    GENERATED_ADMIN_PASSWORD="${ADMIN_PASSWORD}"
  fi
  if [[ -f "${APP_DIR}/shared/.env" ]]; then
    bak="${APP_DIR}/shared/.env.bak.$(date -u +%Y%m%d_%H%M%S)"
    cp -a "${APP_DIR}/shared/.env" "${bak}"
    chown root:root "${bak}"
    chmod 600 "${bak}"
  fi
  install -m 0600 -o root -g root "${ENV_SOURCE}" "${APP_DIR}/shared/.env"
fi

log "Installing CLI /usr/local/sbin/san-wa, config, systemd, cron, logrotate, and sudoers..."
install -d -m 0750 /etc/san-wa
install -o root -g root -m 0750 "${SCRIPT_DIR}/san-wa" /usr/local/sbin/san-wa
ln -sfn /usr/local/sbin/san-wa /usr/local/sbin/san-wa-deploy
cat > /etc/san-wa/san-wa.conf.tmp <<EOF
SAN_WA_APP_DIR="${APP_DIR}"
SAN_WA_DEPLOY_USER="${DEPLOY_USER}"
SAN_WA_DOMAIN="${DOMAIN}"
SAN_WA_PROJECT_NAME="san-whatsapp-gateway"
SAN_WA_KEEP_RELEASES="${KEEP_RELEASES}"
SAN_WA_BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS}"
SAN_WA_HEALTH_TIMEOUT_SECONDS="180"
SAN_WA_PROXY_PORT="${PROXY_PORT}"
SAN_WA_PROXY_MODE="$([ "${SKIP_NGINX}" -eq 1 ] && echo existing || echo standalone)"
SAN_WA_DB_MODE="bundled"
SAN_WA_REDIS_MODE="bundled"
SAN_WA_BUILD_MODE="ghcr"
SAN_WA_REPO_URL="https://github.com/alexsan-dev/san_wa_gateway.git"
EOF
install -o root -g root -m 0640 /etc/san-wa/san-wa.conf.tmp /etc/san-wa/san-wa.conf
ln -sfn /etc/san-wa/san-wa.conf /etc/san-wa/gateway.conf
rm -f /etc/san-wa/san-wa.conf.tmp

install -o root -g root -m 0644 "${SCRIPT_DIR}/san-wa.service" /etc/systemd/system/san-wa.service
install -o root -g root -m 0644 "${SCRIPT_DIR}/san-wa-backup.cron" /etc/cron.d/san-wa-backup
if [[ -f "${SCRIPT_DIR}/san-wa-backup.logrotate" ]]; then
  install -o root -g root -m 0644 "${SCRIPT_DIR}/san-wa-backup.logrotate" /etc/logrotate.d/san-wa-backup
fi
touch /var/log/san-wa-backup.log && chmod 600 /var/log/san-wa-backup.log
if command -v systemctl >/dev/null 2>&1; then
  systemctl daemon-reload
  systemctl enable san-wa.service >/dev/null
fi

sudoers_tmp="$(mktemp "${TMPDIR:-/tmp}/san-wa-sudoers.XXXXXX")"
cat > "${sudoers_tmp}" <<EOF
Defaults:${DEPLOY_USER} !requiretty
${DEPLOY_USER} ALL=(root) NOPASSWD: /usr/local/sbin/san-wa app-dir, /usr/local/sbin/san-wa current-release, /usr/local/sbin/san-wa status, /usr/local/sbin/san-wa doctor, /usr/local/sbin/san-wa whats-new, /usr/local/sbin/san-wa down, /usr/local/sbin/san-wa stop, /usr/local/sbin/san-wa boot, /usr/local/sbin/san-wa backup, /usr/local/sbin/san-wa seed, /usr/local/sbin/san-wa restart, /usr/local/sbin/san-wa restart api, /usr/local/sbin/san-wa restart worker, /usr/local/sbin/san-wa restart dashboard, /usr/local/sbin/san-wa restart waha, /usr/local/sbin/san-wa restart postgres, /usr/local/sbin/san-wa restart redis, /usr/local/sbin/san-wa restart proxy, /usr/local/sbin/san-wa rollback, /usr/local/sbin/san-wa update --tag *, /usr/local/sbin/san-wa logs, /usr/local/sbin/san-wa logs api *, /usr/local/sbin/san-wa logs worker *, /usr/local/sbin/san-wa logs dashboard *, /usr/local/sbin/san-wa logs waha *, /usr/local/sbin/san-wa logs postgres *, /usr/local/sbin/san-wa logs redis *, /usr/local/sbin/san-wa logs proxy *, /usr/local/sbin/san-wa-deploy app-dir, /usr/local/sbin/san-wa-deploy current-release, /usr/local/sbin/san-wa-deploy status, /usr/local/sbin/san-wa-deploy doctor, /usr/local/sbin/san-wa-deploy whats-new, /usr/local/sbin/san-wa-deploy down, /usr/local/sbin/san-wa-deploy stop, /usr/local/sbin/san-wa-deploy boot, /usr/local/sbin/san-wa-deploy backup, /usr/local/sbin/san-wa-deploy seed, /usr/local/sbin/san-wa-deploy restart, /usr/local/sbin/san-wa-deploy rollback, /usr/local/sbin/san-wa-deploy update --tag *
EOF
visudo -cf "${sudoers_tmp}" >/dev/null || { rm -f "${sudoers_tmp}"; die "Generated sudoers file failed syntax validation."; }
install -o root -g root -m 0440 "${sudoers_tmp}" /etc/sudoers.d/san-wa
rm -f "${sudoers_tmp}"

if [[ "${SKIP_NGINX}" -eq 0 ]]; then
  command -v nginx >/dev/null 2>&1 || install_packages nginx
  rendered_vhost="$(mktemp "${TMPDIR:-/tmp}/san-wa-nginx.XXXXXX")"
  sed -e "s|__DOMAIN__|${DOMAIN}|g" -e "s|__PROXY_PORT__|${PROXY_PORT}|g" \
    "${SCRIPT_DIR}/nginx-site.conf.template" > "${rendered_vhost}"
  if [[ -d /etc/nginx/sites-available && -d /etc/nginx/sites-enabled ]]; then
    nginx_target="/etc/nginx/sites-available/${DOMAIN}.conf"
    if [[ -f "${nginx_target}" ]]; then
      install -d -m 0700 /root/nginx-backups
      cp -a "${nginx_target}" "/root/nginx-backups/${DOMAIN}.conf.bak.$(date -u +%Y%m%d_%H%M%S)"
    fi
    install -o root -g root -m 0644 "${rendered_vhost}" "${nginx_target}"
    ln -sfn "${nginx_target}" "/etc/nginx/sites-enabled/${DOMAIN}.conf"
  else
    nginx_target="/etc/nginx/conf.d/${DOMAIN}.conf"
    if [[ -f "${nginx_target}" ]]; then
      install -d -m 0700 /root/nginx-backups
      cp -a "${nginx_target}" "/root/nginx-backups/${DOMAIN}.conf.bak.$(date -u +%Y%m%d_%H%M%S)"
    fi
    install -o root -g root -m 0644 "${rendered_vhost}" "${nginx_target}"
  fi
  rm -f "${rendered_vhost}"
  nginx -t
  command -v systemctl >/dev/null 2>&1 && systemctl reload nginx || true

  if [[ -n "${TLS_EMAIL}" ]]; then
    dns_ips="$(getent ahosts "${DOMAIN}" 2>/dev/null | awk '{print $1}' | sort -u || true)"
    if [[ -z "${dns_ips}" ]]; then
      TLS_FAILED=1
      warn "DNS lookup for ${DOMAIN} failed (NXDOMAIN). Skipping Certbot."
    else
      command -v certbot >/dev/null 2>&1 || install_packages certbot python3-certbot-nginx
      if certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos --email "${TLS_EMAIL}" --redirect; then
        TLS_ACTIVE=1
      else
        TLS_FAILED=1
        warn "Certbot failed; run: certbot --nginx -d ${DOMAIN} --redirect"
      fi
    fi
  fi
fi

log "Host bootstrap complete."
printf '  APP_DIR : %s\n  Config  : /etc/san-wa/san-wa.conf\n  CLI     : /usr/local/sbin/san-wa\n' "${APP_DIR}"
if [[ -n "${GENERATED_ADMIN_PASSWORD}" ]]; then
  if [[ -t 1 ]]; then
    printf '  Admin   : %s / %s\n' "${ADMIN_EMAIL}" "${GENERATED_ADMIN_PASSWORD}"
  else
    printf "  Admin   : %s (password saved in %s/shared/.env, root:root 0600)\n" "${ADMIN_EMAIL}" "${APP_DIR}"
  fi
fi
