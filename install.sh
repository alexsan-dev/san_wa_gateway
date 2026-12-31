#!/usr/bin/env bash
# SAN WhatsApp Gateway — Production-First Server Installer (`./install.sh`)
# Run directly on your Linux server (as root or via sudo) to install, configure,
# start, migrate, and seed SAN WhatsApp Gateway in under 5 minutes.
set -euo pipefail
IFS=$'\n\t'

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ASSETS_DIR="${ROOT_DIR}/infra/vps"
TEMPLATES_DIR="${ROOT_DIR}/infra/proxy-templates"
ENV_TEMPLATE="${ROOT_DIR}/.env.production.example"

DOMAIN=""
VHOST_USER=""
DEPLOY_USER="san-wa"
APP_DIR=""
PROXY_PORT="3000"
PROXY_MODE="existing"
TLS_EMAIL=""
DB_MODE="bundled"
EXTERNAL_DATABASE_URL=""
REDIS_MODE="bundled"
EXTERNAL_REDIS_URL=""
BUILD_MODE="ghcr"
ENABLE_LANDING_PAGE="false"
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
INSTALL_DOCKER=1
SKIP_START=0
RESET_ENV=0
NON_INTERACTIVE=0
DRY_RUN=0
UPGRADE_MODE=0
NO_UPDATE_CHECK=0
KEEP_RELEASES="5"
BACKUP_RETENTION_DAYS="7"

WIZARD_VERSION="$(sed -nE 's/^SAN_WA_VERSION="([^"]+)"/\1/p' "${ASSETS_DIR}/san-wa" 2>/dev/null | head -n 1 || true)"
[[ -n "${WIZARD_VERSION}" ]] || WIZARD_VERSION="0.0.0"

EXISTING_CONF=""
EXISTING_APP_DIR=""
EXISTING_DOMAIN=""
EXISTING_DEPLOY_USER=""
EXISTING_BUILD_MODE=""
EXISTING_CLI_VERSION=""
EXISTING_IMAGE_TAG=""
LATEST_VERSION=""
TARGET_VERSION="${WIZARD_VERSION}"

GENERATED_ADMIN_PASSWORD=""
TLS_STATUS="skipped (existing reverse proxy)"

log() { printf '[install] %s\n' "$*"; }
warn() { printf '[install] WARNING: %s\n' "$*" >&2; }

# Diagnostic helper (inlined: install.sh must stay self-contained in the npm tarball).
SAN_DOCS_BASE_URL="https://github.com/alexsan-dev/san_wa_gateway/blob/main/docs/TROUBLESHOOTING.md"
san_docs_url() { printf '%s#%s' "${SAN_DOCS_BASE_URL}" "${1#\#}"; }
san_die_with_doc() {
  local code="$1" anchor="$2" fix="$3" message="$4"
  printf '[install] ERROR: %s\n' "${message}" >&2
  printf '[%s] %s\n-> Fix: %s\n-> Docs: %s\n' "${code}" "${message}" "${fix}" "$(san_docs_url "${anchor}")" >&2
  exit 1
}
die() { san_die_with_doc ERR_INSTALL_FAILED err-install-failed "Run ./install.sh --help, correct the reported option or missing file, and retry." "$*"; }

usage() {
  cat <<'EOF'
Usage:
  sudo npx @alexsan-dev/san-wa-gateway [OPTIONS]
  sudo ./install.sh [OPTIONS]

Server-First Installer for SAN WhatsApp Gateway.
When launched with no flags on an interactive terminal, starts a guided wizard.

Options:
  --domain <fqdn>            Public HTTPS hostname (e.g. wa.example.com)
  --vhost-user <user>        Mount inside an existing vhost user (e.g. CloudPanel user)
  --deploy-user <user>       Dedicated service user when --vhost-user is not set (default: san-wa)
  --app-dir <path>           Override install root (default: auto-detect existing, /opt/san-wa or /home/<vhost-user>/htdocs/<domain>)
  --proxy-port <port>        Loopback port bound by container proxy (default: 3000)
  --proxy-mode <mode>        existing | standalone (default: existing)
  --tls-email <email>        Issue Let's Encrypt TLS certificate (standalone mode; requires DNS A/AAAA)
  --db-mode <mode>           bundled | external (default: bundled)
  --database-url <url>       External PostgreSQL connection string (when --db-mode external)
  --redis-mode <mode>        bundled | external (default: bundled)
  --redis-url <url>          External Redis connection string (when --redis-mode external)
  --build-local              Build container images from source instead of pulling GHCR images
  --with-landing             Enable optional public landing page on / (console moves to /dashboard)
  --no-landing               Disable public landing page (default: / opens console/login directly)
  --admin-email <email>      Initial administrator email (default: admin@<domain>)
  --admin-password <pass>    Initial administrator password (random 24-char generated if omitted)
  --no-install-docker        Fail instead of installing Docker Engine automatically if missing
  --reset-env                Backup existing shared/.env and write a fresh configuration
  --skip-start               Install host config, wrapper, and secrets without starting containers
  --non-interactive          Fail instead of prompting if required options are missing
  --upgrade                  Upgrade an existing installation (refreshes CLI/host rules & pulls target release)
  --no-update-check          Skip checking GitHub Releases for a newer version
  --dry-run                  Validate inputs and print generated config/plan without modifying system
  -h, --help                 Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --vhost-user) VHOST_USER="${2:-}"; shift 2 ;;
    --deploy-user) DEPLOY_USER="${2:-}"; shift 2 ;;
    --app-dir) APP_DIR="${2:-}"; shift 2 ;;
    --proxy-port) PROXY_PORT="${2:-}"; shift 2 ;;
    --proxy-mode) PROXY_MODE="${2:-}"; shift 2 ;;
    --tls-email) TLS_EMAIL="${2:-}"; shift 2 ;;
    --db-mode) DB_MODE="${2:-}"; shift 2 ;;
    --database-url) EXTERNAL_DATABASE_URL="${2:-}"; shift 2 ;;
    --redis-mode) REDIS_MODE="${2:-}"; shift 2 ;;
    --redis-url) EXTERNAL_REDIS_URL="${2:-}"; shift 2 ;;
    --build-local) BUILD_MODE="local"; shift ;;
    --with-landing) ENABLE_LANDING_PAGE="true"; shift ;;
    --no-landing) ENABLE_LANDING_PAGE="false"; shift ;;
    --admin-email) ADMIN_EMAIL="${2:-}"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD="${2:-}"; shift 2 ;;
    --no-install-docker) INSTALL_DOCKER=0; shift ;;
    --reset-env) RESET_ENV=1; shift ;;
    --skip-start) SKIP_START=1; shift ;;
    --non-interactive) NON_INTERACTIVE=1; shift ;;
    --upgrade) UPGRADE_MODE=1; shift ;;
    --no-update-check) NO_UPDATE_CHECK=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown option: $1" ;;
  esac
done

prompt_default() {
  local label="$1" default_val="$2" var_name="$3" input=""
  if [[ -n "${default_val}" ]]; then
    read -r -p "${label} [${default_val}]: " input
    printf -v "${var_name}" '%s' "${input:-${default_val}}"
  else
    read -r -p "${label}: " input
    printf -v "${var_name}" '%s' "${input}"
  fi
}

version_gt() {
  local a="${1#v}" b="${2#v}"
  a="${a%%-*}"; b="${b%%-*}"
  [[ "${a}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "${b}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || return 1
  local a1 a2 a3 b1 b2 b3
  IFS='.' read -r a1 a2 a3 <<< "${a}"
  IFS='.' read -r b1 b2 b3 <<< "${b}"
  (( a1 != b1 )) && { (( a1 > b1 )); return; }
  (( a2 != b2 )) && { (( a2 > b2 )); return; }
  (( a3 > b3 ))
}

read_existing_conf() {
  local cfg="" raw_line key val
  if [[ -r /etc/san-wa/san-wa.conf ]]; then
    cfg="/etc/san-wa/san-wa.conf"
  elif [[ -r /etc/san-wa/gateway.conf ]]; then
    cfg="/etc/san-wa/gateway.conf"
  fi
  [[ -n "${cfg}" ]] || return 0
  EXISTING_CONF="${cfg}"
  while IFS= read -r raw_line || [[ -n "${raw_line}" ]]; do
    [[ "${raw_line}" =~ ^[[:space:]]*(#.*)?$ ]] && continue
    if [[ "${raw_line}" =~ ^([A-Z0-9_]+)=(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"
      val="${BASH_REMATCH[2]}"
      val="${val#\"}"
      val="${val%\"}"
      case "${key}" in
        SAN_WA_APP_DIR) EXISTING_APP_DIR="${val}" ;;
        SAN_WA_DOMAIN) EXISTING_DOMAIN="${val}" ;;
        SAN_WA_DEPLOY_USER) EXISTING_DEPLOY_USER="${val}" ;;
        SAN_WA_BUILD_MODE) EXISTING_BUILD_MODE="${val}" ;;
      esac
    fi
  done < "${cfg}"
  if [[ -x /usr/local/sbin/san-wa ]]; then
    EXISTING_CLI_VERSION="$(sed -nE 's/^SAN_WA_VERSION="([^"]+)"/\1/p' /usr/local/sbin/san-wa 2>/dev/null | head -n 1 || true)"
  fi
  if [[ -n "${EXISTING_APP_DIR}" && -r "${EXISTING_APP_DIR}/shared/.env" ]]; then
    EXISTING_IMAGE_TAG="$(grep -E '^IMAGE_TAG=' "${EXISTING_APP_DIR}/shared/.env" 2>/dev/null | tail -n 1 | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' || true)"
  fi
}

fetch_latest_release_version() {
  if [[ "${DRY_RUN}" -eq 1 || "${NON_INTERACTIVE}" -eq 1 || "${NO_UPDATE_CHECK}" -eq 1 || "${SAN_WA_NO_UPDATE_CHECK:-0}" == "1" ]]; then
    return 0
  fi
  command -v curl >/dev/null 2>&1 || return 0
  local resp tag
  resp="$(curl -fsSL --max-time 3 -H 'Accept: application/vnd.github+json' \
    'https://api.github.com/repos/alexsan-dev/san_wa_gateway/releases/latest' 2>/dev/null || true)"
  tag="$(printf '%s' "${resp}" | sed -nE 's/.*"tag_name"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' | head -n 1)"
  tag="${tag#v}"
  if [[ "${tag}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    LATEST_VERSION="${tag}"
    if version_gt "${LATEST_VERSION}" "${TARGET_VERSION}"; then
      TARGET_VERSION="${LATEST_VERSION}"
    fi
  fi
}

install_host_assets() {
  local deploy_user="$1"
  install -o root -g root -m 0750 "${ASSETS_DIR}/san-wa" /usr/local/sbin/san-wa
  ln -sfn /usr/local/sbin/san-wa /usr/local/sbin/san-wa-deploy
  install -o root -g root -m 0644 "${ASSETS_DIR}/san-wa.service" /etc/systemd/system/san-wa.service
  install -o root -g root -m 0644 "${ASSETS_DIR}/san-wa-backup.cron" /etc/cron.d/san-wa-backup
  if [[ -f "${ASSETS_DIR}/san-wa-backup.logrotate" ]]; then
    install -o root -g root -m 0644 "${ASSETS_DIR}/san-wa-backup.logrotate" /etc/logrotate.d/san-wa-backup
  fi
  touch /var/log/san-wa-backup.log && chmod 600 /var/log/san-wa-backup.log
  if command -v systemctl >/dev/null 2>&1; then
    systemctl daemon-reload
    systemctl enable san-wa.service >/dev/null
  fi

  local sudoers_tmp
  sudoers_tmp="$(mktemp "${TMPDIR:-/tmp}/san-wa-sudoers.XXXXXX")"
  cat > "${sudoers_tmp}" <<EOF
Defaults:${deploy_user} !requiretty
${deploy_user} ALL=(root) NOPASSWD: /usr/local/sbin/san-wa app-dir, /usr/local/sbin/san-wa current-release, /usr/local/sbin/san-wa status, /usr/local/sbin/san-wa doctor, /usr/local/sbin/san-wa check-update, /usr/local/sbin/san-wa whats-new, /usr/local/sbin/san-wa down, /usr/local/sbin/san-wa stop, /usr/local/sbin/san-wa boot, /usr/local/sbin/san-wa backup, /usr/local/sbin/san-wa seed, /usr/local/sbin/san-wa restart, /usr/local/sbin/san-wa restart api, /usr/local/sbin/san-wa restart worker, /usr/local/sbin/san-wa restart dashboard, /usr/local/sbin/san-wa restart waha, /usr/local/sbin/san-wa restart postgres, /usr/local/sbin/san-wa restart redis, /usr/local/sbin/san-wa restart proxy, /usr/local/sbin/san-wa rollback, /usr/local/sbin/san-wa update --tag *, /usr/local/sbin/san-wa logs, /usr/local/sbin/san-wa logs api *, /usr/local/sbin/san-wa logs worker *, /usr/local/sbin/san-wa logs dashboard *, /usr/local/sbin/san-wa logs waha *, /usr/local/sbin/san-wa logs postgres *, /usr/local/sbin/san-wa logs redis *, /usr/local/sbin/san-wa logs proxy *, /usr/local/sbin/san-wa-deploy app-dir, /usr/local/sbin/san-wa-deploy current-release, /usr/local/sbin/san-wa-deploy status, /usr/local/sbin/san-wa-deploy doctor, /usr/local/sbin/san-wa-deploy check-update, /usr/local/sbin/san-wa-deploy whats-new, /usr/local/sbin/san-wa-deploy down, /usr/local/sbin/san-wa-deploy stop, /usr/local/sbin/san-wa-deploy boot, /usr/local/sbin/san-wa-deploy backup, /usr/local/sbin/san-wa-deploy seed, /usr/local/sbin/san-wa-deploy restart, /usr/local/sbin/san-wa-deploy rollback, /usr/local/sbin/san-wa-deploy update --tag *
EOF
  visudo -cf "${sudoers_tmp}" >/dev/null || { rm -f "${sudoers_tmp}"; die "Generated sudoers file failed syntax validation."; }
  install -o root -g root -m 0440 "${sudoers_tmp}" /etc/sudoers.d/san-wa
  rm -f "${sudoers_tmp}"
}

run_upgrade_flow() {
  if [[ "${DRY_RUN}" -eq 1 ]]; then
    echo "[install] DRY RUN - upgrade plan (no system files modified)."
    echo "  Installer Version : v${WIZARD_VERSION}"
    echo "  Target Tag        : v${TARGET_VERSION}"
    echo "  Existing Config   : ${EXISTING_CONF:-<none detected>}"
    echo "  Existing APP_DIR  : ${EXISTING_APP_DIR:-<none detected>}"
    echo "  Existing CLI      : ${EXISTING_CLI_VERSION:+v${EXISTING_CLI_VERSION}}${EXISTING_CLI_VERSION:-<unknown>}"
    exit 0
  fi
  if [[ "${EUID}" -ne 0 ]]; then
    san_die_with_doc ERR_ROOT_REQUIRED err-root-required "Re-run with sudo (sudo ./install.sh --upgrade or sudo npx @alexsan-dev/san-wa-gateway --upgrade)." "Upgrading an existing installation must run as root."
  fi
  [[ -n "${EXISTING_CONF}" && -n "${EXISTING_APP_DIR}" && -f "${EXISTING_APP_DIR}/shared/.env" ]] \
    || die "No existing installation found (${EXISTING_CONF:-/etc/san-wa/san-wa.conf} / shared/.env missing). Run without --upgrade to perform a fresh install."
  local target_user="${EXISTING_DEPLOY_USER:-${DEPLOY_USER}}"
  [[ "${target_user}" =~ ^[a-z_][a-z0-9_-]*$ && "${target_user}" != "root" ]] || die "Invalid deploy user in ${EXISTING_CONF}: ${target_user}"

  log "Refreshing host CLI, systemd, cron, logrotate, and hardened sudoers (v${WIZARD_VERSION})..."
  install_host_assets "${target_user}"

  chown root:root "${EXISTING_APP_DIR}"
  chmod 0750 "${EXISTING_APP_DIR}"
  [[ -d "${EXISTING_APP_DIR}/releases" ]] && { chown root:root "${EXISTING_APP_DIR}/releases"; chmod 0750 "${EXISTING_APP_DIR}/releases"; }
  [[ -d "${EXISTING_APP_DIR}/shared" ]] && { chown root:root "${EXISTING_APP_DIR}/shared"; chmod 0700 "${EXISTING_APP_DIR}/shared"; }
  chown root:root "${EXISTING_APP_DIR}/shared/.env" && chmod 600 "${EXISTING_APP_DIR}/shared/.env"
  [[ -d "${EXISTING_APP_DIR}/backups" ]] && { chown root:root "${EXISTING_APP_DIR}/backups"; chmod 0700 "${EXISTING_APP_DIR}/backups"; }
  [[ -d "${EXISTING_APP_DIR}/repo" ]] && { chown -R root:root "${EXISTING_APP_DIR}/repo"; chmod 0750 "${EXISTING_APP_DIR}/repo"; }

  local update_args=(update --tag "v${TARGET_VERSION}")
  [[ "${BUILD_MODE}" == "local" ]] && update_args+=(--build-local)
  log "Upgrading SAN WhatsApp Gateway to v${TARGET_VERSION}..."
  /usr/local/sbin/san-wa "${update_args[@]}"
  /usr/local/sbin/san-wa doctor
  echo ""
  echo "=============================================================="
  echo "  SAN WhatsApp Gateway upgraded to v${TARGET_VERSION}!"
  echo "=============================================================="
  echo "  Domain         : https://${EXISTING_DOMAIN:-<configured>}"
  echo "  Install Dir    : ${EXISTING_APP_DIR}"
  echo "  CLI Version    : v${WIZARD_VERSION}"
  echo "  Check Updates  : sudo san-wa check-update"
  exit 0
}

read_existing_conf
fetch_latest_release_version

if [[ "${UPGRADE_MODE}" -eq 1 ]]; then
  run_upgrade_flow
fi

if [[ "${NON_INTERACTIVE}" -eq 0 && -t 0 && -z "${DOMAIN}" && "${DRY_RUN}" -eq 0 ]]; then
  echo "=============================================================="
  echo "  SAN WhatsApp Gateway v${WIZARD_VERSION} - Production Server Installer"
  echo "=============================================================="
  echo ""
  if [[ -n "${EXISTING_APP_DIR}" && -f "${EXISTING_APP_DIR}/shared/.env" ]]; then
    local_update_available=0
    if [[ -n "${EXISTING_CLI_VERSION}" ]] && version_gt "${TARGET_VERSION}" "${EXISTING_CLI_VERSION}"; then
      local_update_available=1
    elif [[ -z "${EXISTING_CLI_VERSION}" ]]; then
      local_update_available=1
    fi
    echo "Existing installation detected:"
    echo "  Domain         : ${EXISTING_DOMAIN:-<unset>}"
    echo "  Install Dir    : ${EXISTING_APP_DIR}"
    echo "  Installed CLI  : ${EXISTING_CLI_VERSION:+v${EXISTING_CLI_VERSION}}${EXISTING_CLI_VERSION:-<unknown>}"
    echo "  Image Tag      : ${EXISTING_IMAGE_TAG:-latest}"
    echo "  Installer Pkg  : v${WIZARD_VERSION}"
    [[ -n "${LATEST_VERSION}" ]] && echo "  Latest Release : v${LATEST_VERSION}"
    if (( local_update_available == 1 )); then
      echo "  Status         : New version available (v${TARGET_VERSION})"
    else
      echo "  Status         : Already up to date (v${WIZARD_VERSION})"
    fi
    echo ""
    echo "Choose an action:"
    echo "  1) Upgrade / sync installation to v${TARGET_VERSION} (preserves .env, DB & WhatsApp sessions)"
    echo "  2) Reconfigure installation (full guided wizard)"
    echo "  3) Exit without changes"
    default_action="3"
    (( local_update_available == 1 )) && default_action="1"
    wizard_choice=""
    prompt_default "Selection" "${default_action}" wizard_choice
    case "${wizard_choice}" in
      1) run_upgrade_flow ;;
      2)
        DOMAIN="${EXISTING_DOMAIN}"
        APP_DIR="${EXISTING_APP_DIR}"
        [[ -n "${EXISTING_DEPLOY_USER}" ]] && DEPLOY_USER="${EXISTING_DEPLOY_USER}"
        [[ -n "${EXISTING_BUILD_MODE}" ]] && BUILD_MODE="${EXISTING_BUILD_MODE}"
        ;;
      *)
        log "No changes made."
        exit 0
        ;;
    esac
  fi
  if [[ -n "${LATEST_VERSION}" ]] && version_gt "${LATEST_VERSION}" "${WIZARD_VERSION}"; then
    warn "A newer installer release is available: v${LATEST_VERSION} (running v${WIZARD_VERSION})."
    warn "Recommended: sudo npx @alexsan-dev/san-wa-gateway@latest"
    echo ""
  fi
  while [[ -z "${DOMAIN}" ]]; do
    prompt_default "Public domain name (e.g. wa.example.com)" "" DOMAIN
  done
  prompt_default "Target vhost user (leave empty for standalone /opt/san-wa)" "" VHOST_USER
  prompt_default "Reverse proxy mode (existing for CloudPanel/Caddy/Traefik, or standalone Nginx)" "existing" PROXY_MODE
  if [[ "${PROXY_MODE}" == "standalone" ]]; then
    prompt_default "Let's Encrypt TLS email (optional, requires active DNS A/AAAA)" "" TLS_EMAIL
  fi
  prompt_default "Loopback proxy port on 127.0.0.1" "3000" PROXY_PORT
  prompt_default "PostgreSQL mode (bundled or external)" "bundled" DB_MODE
  if [[ "${DB_MODE}" == "external" ]]; then
    prompt_default "External PostgreSQL URL (postgresql://user:pass@host:5432/db)" "" EXTERNAL_DATABASE_URL
  fi
  prompt_default "Redis mode (bundled or external)" "bundled" REDIS_MODE
  if [[ "${REDIS_MODE}" == "external" ]]; then
    prompt_default "External Redis URL (redis://host:6379/2)" "" EXTERNAL_REDIS_URL
  fi
  prompt_default "Initial admin email" "admin@${DOMAIN}" ADMIN_EMAIL
  local_build_choice="n"
  read -r -p "Build containers locally from source instead of GHCR images? [y/N]: " local_build_choice
  [[ "${local_build_choice}" =~ ^[Yy]$ ]] && BUILD_MODE="local"
  local_landing_choice="n"
  read -r -p "Enable optional public landing page on / (moves admin console to /dashboard)? [y/N]: " local_landing_choice
  [[ "${local_landing_choice}" =~ ^[Yy]$ ]] && ENABLE_LANDING_PAGE="true"
fi

[[ -n "${DOMAIN}" ]] || { usage >&2; die "--domain is required."; }
[[ "${DOMAIN}" =~ ^[A-Za-z0-9.-]+$ ]] || die "Invalid domain format: ${DOMAIN}"
[[ "${PROXY_PORT}" =~ ^[0-9]+$ ]] && (( PROXY_PORT >= 1 && PROXY_PORT <= 65535 )) || die "Invalid --proxy-port: ${PROXY_PORT}"
[[ "${PROXY_MODE}" == "existing" || "${PROXY_MODE}" == "standalone" ]] || die "--proxy-mode must be 'existing' or 'standalone'."
[[ "${DB_MODE}" == "bundled" || "${DB_MODE}" == "external" ]] || die "--db-mode must be 'bundled' or 'external'."
[[ "${REDIS_MODE}" == "bundled" || "${REDIS_MODE}" == "external" ]] || die "--redis-mode must be 'bundled' or 'external'."

detect_existing_app_dir() {
  local home candidate
  local candidates=()

  if [[ -f /opt/san-wa/shared/.env ]]; then
    printf '%s\n' /opt/san-wa
    return 0
  fi

  home="$(getent passwd "${DEPLOY_USER}" 2>/dev/null | cut -d: -f6 || true)"
  if [[ -n "${home}" ]]; then
    if [[ -f "${home}/htdocs/${DOMAIN}/shared/.env" ]]; then
      printf '%s\n' "${home}/htdocs/${DOMAIN}"
      return 0
    fi
    if [[ -f "${home}/shared/.env" ]]; then
      printf '%s\n' "${home}"
      return 0
    fi
  fi

  for candidate in /home/*/htdocs/"${DOMAIN}"/shared/.env; do
    [[ -f "${candidate}" ]] || continue
    candidates+=("$(dirname "$(dirname "${candidate}")")")
  done
  if (( ${#candidates[@]} == 1 )); then
    printf '%s\n' "${candidates[0]}"
    return 0
  fi
  if (( ${#candidates[@]} > 1 )); then
    printf '[install] ERROR: multiple existing installations detected for %s:\n' "${DOMAIN}" >&2
    printf '  %s\n' "${candidates[@]}" >&2
    printf '[install] Re-run with --app-dir <path> to choose one.\n' >&2
    return 1
  fi
  return 2
}

if [[ -n "${VHOST_USER}" ]]; then
  DEPLOY_USER="${VHOST_USER}"
  [[ "${DEPLOY_USER}" != "root" ]] || die "--vhost-user cannot be root."
  if [[ -z "${APP_DIR}" ]]; then
    # Default fresh installs to root-owned /opt/san-wa so the vhost user cannot rename releases/current.
    if [[ -f "/home/${VHOST_USER}/htdocs/${DOMAIN}/shared/.env" ]]; then
      APP_DIR="/home/${VHOST_USER}/htdocs/${DOMAIN}"
      warn "Preserving existing install under ${APP_DIR}; ensure parent directories are not writable by untrusted users."
    else
      APP_DIR="/opt/san-wa"
    fi
  fi
elif [[ -z "${APP_DIR}" ]]; then
  if detected_app_dir="$(detect_existing_app_dir)"; then
    APP_DIR="${detected_app_dir}"
    log "Detected existing installation: ${APP_DIR}"
  else
    detection_rc=$?
    if (( detection_rc == 1 )); then
      exit 1
    fi
    APP_DIR="/opt/san-wa"
  fi
fi

[[ "${DEPLOY_USER}" =~ ^[a-z_][a-z0-9_-]*$ ]] || die "Invalid user name: ${DEPLOY_USER}"
[[ "${DEPLOY_USER}" != "root" ]] || die "Deploy user cannot be root."

while [[ "${APP_DIR}" == */ && "${APP_DIR}" != "/" ]]; do
  APP_DIR="${APP_DIR%/}"
done
[[ "${APP_DIR}" = /* && "${APP_DIR}" != "/" ]] || die "Invalid --app-dir: ${APP_DIR}"
[[ "${APP_DIR}" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "Unsupported characters in --app-dir: ${APP_DIR}"
case "/${APP_DIR}/" in
  */../*|*/./*) die "--app-dir must not contain '.' or '..'." ;;
esac

EMAIL_REGEX='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
[[ -n "${ADMIN_EMAIL}" ]] || ADMIN_EMAIL="admin@${DOMAIN}"
[[ "${ADMIN_EMAIL}" =~ ${EMAIL_REGEX} ]] || die "Invalid --admin-email: ${ADMIN_EMAIL}"
if [[ -n "${TLS_EMAIL}" && ! "${TLS_EMAIL}" =~ ${EMAIL_REGEX} ]]; then
  die "Invalid --tls-email: ${TLS_EMAIL}"
fi
if [[ "${DB_MODE}" == "external" && -z "${EXTERNAL_DATABASE_URL}" ]]; then
  die "--database-url is required when --db-mode=external."
fi
if [[ "${REDIS_MODE}" == "external" && -z "${EXTERNAL_REDIS_URL}" ]]; then
  die "--redis-url is required when --redis-mode=external."
fi
if [[ -n "${ADMIN_PASSWORD}" ]]; then
  (( ${#ADMIN_PASSWORD} >= 12 )) || die "--admin-password must be at least 12 characters."
fi

[[ -f "${ENV_TEMPLATE}" ]] || die "Missing template: ${ENV_TEMPLATE}"
[[ -f "${ASSETS_DIR}/san-wa" ]] || die "Missing CLI script: ${ASSETS_DIR}/san-wa"

profiles=()
[[ "${DB_MODE}" == "bundled" ]] && profiles+=("bundled-postgres")
[[ "${REDIS_MODE}" == "bundled" ]] && profiles+=("bundled-redis")
COMPOSE_PROFILES_VAL="$(IFS=,; echo "${profiles[*]}")"

random_hex() {
  local bytes="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "${bytes}"
  else
    od -An -tx1 -N "${bytes}" /dev/urandom | tr -d ' \n'
  fi
}

random_pass() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | cut -c1-24
  else
    random_hex 16
  fi
}

POSTGRES_PASSWORD="$(random_hex 24)"
REDIS_PASSWORD="$(random_hex 24)"
WAHA_API_KEY="$(random_hex 24)"
WAHA_WEBHOOK_SECRET="$(random_hex 32)"
ENCRYPTION_KEY="$(random_hex 32)"
if [[ -z "${ADMIN_PASSWORD}" ]]; then
  ADMIN_PASSWORD="$(random_pass)"
  GENERATED_ADMIN_PASSWORD="${ADMIN_PASSWORD}"
fi

if [[ "${DB_MODE}" == "bundled" ]]; then
  DATABASE_URL_VAL="postgres://san_wa:${POSTGRES_PASSWORD}@postgres:5432/san_whatsapp_api"
else
  DATABASE_URL_VAL="${EXTERNAL_DATABASE_URL}"
fi

if [[ "${REDIS_MODE}" == "bundled" ]]; then
  REDIS_URL_VAL="redis://:${REDIS_PASSWORD}@redis:6379/2"
else
  REDIS_URL_VAL="${EXTERNAL_REDIS_URL}"
fi

REPO_URL=""
if command -v git >/dev/null 2>&1 && [[ -d "${ROOT_DIR}/.git" ]]; then
  REPO_URL="$(git -C "${ROOT_DIR}" remote get-url origin 2>/dev/null || true)"
fi
[[ -n "${REPO_URL}" ]] || REPO_URL="https://github.com/alexsan-dev/san_wa_gateway.git"

render_production_env() {
  local out_file="$1"
  COMPOSE_PROFILES_VAL="${COMPOSE_PROFILES_VAL}" \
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
  ' "${ENV_TEMPLATE}" > "${out_file}"
}

render_san_wa_conf() {
  local out_file="$1"
  cat > "${out_file}" <<EOF
SAN_WA_APP_DIR="${APP_DIR}"
SAN_WA_DEPLOY_USER="${DEPLOY_USER}"
SAN_WA_DOMAIN="${DOMAIN}"
SAN_WA_PROJECT_NAME="san-whatsapp-gateway"
SAN_WA_KEEP_RELEASES="${KEEP_RELEASES}"
SAN_WA_BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS}"
SAN_WA_HEALTH_TIMEOUT_SECONDS="180"
SAN_WA_PROXY_PORT="${PROXY_PORT}"
SAN_WA_PROXY_MODE="${PROXY_MODE}"
SAN_WA_DB_MODE="${DB_MODE}"
SAN_WA_REDIS_MODE="${REDIS_MODE}"
SAN_WA_BUILD_MODE="${BUILD_MODE}"
SAN_WA_LANDING_PAGE="${ENABLE_LANDING_PAGE}"
SAN_WA_REPO_URL="${REPO_URL}"
EOF
}

if [[ "${DRY_RUN}" -eq 1 ]]; then
  TMP_DRY="$(mktemp -d "${TMPDIR:-/tmp}/san-wa-install-dry.XXXXXX")"
  trap 'rm -rf "${TMP_DRY}"' EXIT
  render_production_env "${TMP_DRY}/.env"
  render_san_wa_conf "${TMP_DRY}/san-wa.conf"
  echo "[install] DRY RUN - no system files modified."
  echo "  Domain           : https://${DOMAIN}"
  echo "  Service User     : ${DEPLOY_USER} (${VHOST_USER:+existing vhost user}${VHOST_USER:-dedicated user})"
  echo "  APP_DIR          : ${APP_DIR}"
  echo "  Proxy Mode       : ${PROXY_MODE} (127.0.0.1:${PROXY_PORT})"
  echo "  DB Mode          : ${DB_MODE}"
  echo "  Redis Mode       : ${REDIS_MODE}"
  echo "  Compose Profiles : ${COMPOSE_PROFILES_VAL:-<none - external DB/Redis>}"
  echo "  Container Build  : ${BUILD_MODE}"
  echo "  Landing Page     : ${ENABLE_LANDING_PAGE}"
  echo ""
  echo "--- Rendered /etc/san-wa/san-wa.conf ---"
  cat "${TMP_DRY}/san-wa.conf"
  echo ""
  echo "--- Rendered shared/.env (secrets redacted) ---"
  sed -E 's/^(POSTGRES_PASSWORD|REDIS_PASSWORD|DATABASE_URL|REDIS_URL|WAHA_API_KEY|WAHA_WEBHOOK_SECRET|ENCRYPTION_KEY|ADMIN_SEED_PASSWORD)=.*$/\1=<redacted>/' "${TMP_DRY}/.env"
  exit 0
fi

if [[ "${EUID}" -ne 0 ]]; then
  if [[ "${SAN_WA_INVOKED_VIA:-}" == "npx" ]]; then
    san_die_with_doc ERR_ROOT_REQUIRED err-root-required "Re-run with sudo (sudo npx @alexsan-dev/san-wa-gateway ...)." "Live installation must run as root."
  fi
  san_die_with_doc ERR_ROOT_REQUIRED err-root-required "Re-run with sudo (sudo ./install.sh ...)." "Live installation must run as root."
fi
command -v apt-get >/dev/null 2>&1 || san_die_with_doc ERR_UNSUPPORTED_DISTRO err-unsupported-distro "Use Ubuntu 22.04/24.04 or Debian 12, or install Docker manually and use docker compose." "Unsupported distribution: apt-get (Debian/Ubuntu) is required."

install_packages() {
  log "Installing system packages: $*"
  DEBIAN_FRONTEND=noninteractive apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"
}

for cmd in curl git sudo openssl tar ca-certificates; do
  command -v "${cmd}" >/dev/null 2>&1 || install_packages "${cmd}"
done

if ! command -v docker >/dev/null 2>&1; then
  if [[ "${INSTALL_DOCKER}" -eq 1 ]]; then
    log "Installing Docker Engine from get.docker.com..."
    docker_tmp="$(mktemp "${TMPDIR:-/tmp}/san-wa-get-docker.XXXXXX.sh")"
    chmod 0700 "${docker_tmp}"
    curl -fsSL https://get.docker.com -o "${docker_tmp}"
    sh "${docker_tmp}" || { rm -f "${docker_tmp}"; die "Docker Engine installation failed."; }
    rm -f "${docker_tmp}"
  else
    san_die_with_doc ERR_DOCKER_MISSING err-docker-missing "Install Docker Engine (https://docs.docker.com/engine/install/) or re-run without --no-install-docker." "Docker is missing (and --no-install-docker was set)."
  fi
fi
docker compose version >/dev/null 2>&1 || install_packages docker-compose-plugin
docker compose version >/dev/null 2>&1 || san_die_with_doc ERR_DOCKER_MISSING err-docker-missing "Install the Docker Compose v2 plugin (apt-get install docker-compose-plugin)." "Docker Compose v2 plugin is required."
command -v systemctl >/dev/null 2>&1 && systemctl enable --now docker >/dev/null 2>&1 || true

if [[ ! -f "${APP_DIR}/shared/.env" && "${RESET_ENV}" -eq 0 ]] && docker info >/dev/null 2>&1; then
  if docker volume ls -q \
    --filter 'label=com.docker.compose.project=san-whatsapp-gateway' \
    --filter 'label=com.docker.compose.volume=pg_data' 2>/dev/null | grep -q .; then
    san_die_with_doc ERR_EXISTING_VOLUMES err-existing-volumes \
      "Re-run with --app-dir <existing install root> (the directory containing shared/.env), or remove the old volume only after taking a backup. Do not use --reset-env alone: the PostgreSQL password would no longer match the existing data volume." \
      "Existing PostgreSQL volume detected but ${APP_DIR}/shared/.env is missing; refusing to generate mismatched credentials."
  fi
fi

# Pre-flight external DB / Redis TCP check before mutating host config
probe_tcp_url() {
  local url="$1" default_port="$2" label="$3"
  local hostport host port
  hostport="$(printf '%s' "${url}" | sed -E 's#^[a-zA-Z0-9+.-]+://([^@/]+@)?([^/?#]+).*#\2#')"
  if [[ "${hostport}" =~ ^\[([0-9a-fA-F:]+)\](:([0-9]+))?$ ]]; then
    host="${BASH_REMATCH[1]}"
    port="${BASH_REMATCH[3]:-${default_port}}"
  else
    host="${hostport%%:*}"
    port="${hostport##*:}"
    [[ "${port}" == "${host}" ]] && port="${default_port}"
  fi
  [[ "${host}" =~ ^[A-Za-z0-9._:-]+$ ]] || san_die_with_doc ERR_EXTERNAL_SERVICE_UNREACHABLE err-external-service-unreachable "Use a valid hostname or IP in the connection URL." "Invalid host in external ${label} URL."
  [[ "${port}" =~ ^[0-9]+$ ]] && (( port >= 1 && port <= 65535 )) || port="${default_port}"
  log "Testing TCP connectivity to external ${label} (${host}:${port})..."
  timeout 5 bash -c 'exec 3<>"/dev/tcp/$1/$2"' _ "${host}" "${port}" >/dev/null 2>&1 \
    || san_die_with_doc ERR_EXTERNAL_SERVICE_UNREACHABLE err-external-service-unreachable "Check the URL, firewall, and pg_hba.conf (see docs/EXTERNAL_SERVICES.md)." "Cannot reach external ${label} at ${host}:${port}."
}

[[ "${DB_MODE}" == "external" ]] && probe_tcp_url "${DATABASE_URL_VAL}" "5432" "PostgreSQL"
[[ "${REDIS_MODE}" == "external" ]] && probe_tcp_url "${REDIS_URL_VAL}" "6379" "Redis"

if ! id -u "${DEPLOY_USER}" >/dev/null 2>&1; then
  log "Creating user ${DEPLOY_USER}..."
  useradd --create-home --shell /bin/bash "${DEPLOY_USER}"
fi
DEPLOY_GROUP="$(id -gn "${DEPLOY_USER}")"

log "Preparing directory structure in ${APP_DIR}..."
install -d -m 0750 -o root -g root "${APP_DIR}"
install -d -m 0750 -o root -g root "${APP_DIR}/releases"
install -d -m 0700 -o root -g root \
  "${APP_DIR}/shared" "${APP_DIR}/backups" "${APP_DIR}/backups/postgres"

if [[ -f "${APP_DIR}/shared/.env" && "${RESET_ENV}" -eq 0 ]]; then
  log "Preserving existing ${APP_DIR}/shared/.env (pass --reset-env to regenerate)."
  chown root:root "${APP_DIR}/shared/.env"
  chmod 600 "${APP_DIR}/shared/.env"
  GENERATED_ADMIN_PASSWORD=""
else
  if [[ -f "${APP_DIR}/shared/.env" ]]; then
    bak="${APP_DIR}/shared/.env.bak.$(date -u +%Y%m%d_%H%M%S)"
    cp -a "${APP_DIR}/shared/.env" "${bak}"
    chown root:root "${bak}"
    chmod 600 "${bak}"
    log "Backed up existing secrets to ${bak}"
  fi
  env_tmp="$(mktemp "${TMPDIR:-/tmp}/san-wa-env.XXXXXX")"
  render_production_env "${env_tmp}"
  install -m 0600 -o root -g root "${env_tmp}" "${APP_DIR}/shared/.env"
  rm -f "${env_tmp}"
  log "Wrote secrets to ${APP_DIR}/shared/.env (root:root chmod 600)"
fi

log "Installing CLI /usr/local/sbin/san-wa, config, systemd unit, cron, logrotate, and sudoers..."
install -d -m 0750 /etc/san-wa
conf_tmp="$(mktemp "${TMPDIR:-/tmp}/san-wa-conf.XXXXXX")"
render_san_wa_conf "${conf_tmp}"
install -o root -g root -m 0640 "${conf_tmp}" /etc/san-wa/san-wa.conf
ln -sfn /etc/san-wa/san-wa.conf /etc/san-wa/gateway.conf
rm -f "${conf_tmp}"

install_host_assets "${DEPLOY_USER}"

if [[ "${PROXY_MODE}" == "standalone" ]]; then
  command -v nginx >/dev/null 2>&1 || install_packages nginx
  log "Configuring standalone Nginx virtual host for ${DOMAIN}..."
  nginx_tmp="$(mktemp)"
  sed -e "s|__DOMAIN__|${DOMAIN}|g" -e "s|__PROXY_PORT__|${PROXY_PORT}|g" \
    "${ASSETS_DIR}/nginx-site.conf.template" > "${nginx_tmp}"
  if [[ -d /etc/nginx/sites-available && -d /etc/nginx/sites-enabled ]]; then
    nginx_target="/etc/nginx/sites-available/${DOMAIN}.conf"
    if [[ -f "${nginx_target}" ]]; then
      install -d -m 0700 /root/nginx-backups
      cp -a "${nginx_target}" "/root/nginx-backups/${DOMAIN}.conf.bak.$(date -u +%Y%m%d_%H%M%S)"
    fi
    install -o root -g root -m 0644 "${nginx_tmp}" "${nginx_target}"
    ln -sfn "${nginx_target}" "/etc/nginx/sites-enabled/${DOMAIN}.conf"
  else
    nginx_target="/etc/nginx/conf.d/${DOMAIN}.conf"
    if [[ -f "${nginx_target}" ]]; then
      install -d -m 0700 /root/nginx-backups
      cp -a "${nginx_target}" "/root/nginx-backups/${DOMAIN}.conf.bak.$(date -u +%Y%m%d_%H%M%S)"
    fi
    install -o root -g root -m 0644 "${nginx_tmp}" "${nginx_target}"
  fi
  rm -f "${nginx_tmp}"
  nginx -t
  command -v systemctl >/dev/null 2>&1 && systemctl reload nginx || true

  if [[ -n "${TLS_EMAIL}" ]]; then
    dns_ips="$(getent ahosts "${DOMAIN}" 2>/dev/null | awk '{print $1}' | sort -u || true)"
    if [[ -z "${dns_ips}" ]]; then
      TLS_STATUS="SKIPPED (DNS NXDOMAIN for ${DOMAIN})"
      warn "DNS lookup for ${DOMAIN} returned no A/AAAA record (NXDOMAIN). Fix DNS, then run: sudo certbot --nginx -d ${DOMAIN} --redirect"
    else
      command -v certbot >/dev/null 2>&1 || install_packages certbot python3-certbot-nginx
      if certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos --email "${TLS_EMAIL}" --redirect; then
        TLS_STATUS="active (Let's Encrypt)"
      else
        TLS_STATUS="FAILED - run: sudo certbot --nginx -d ${DOMAIN} --redirect"
        warn "Certbot failed for ${DOMAIN}. Fix DNS/firewall and run: sudo certbot --nginx -d ${DOMAIN} --redirect"
      fi
    fi
  else
    TLS_STATUS="not configured (run certbot --nginx -d ${DOMAIN})"
  fi
fi

if [[ -d "${ROOT_DIR}/.git" && ! -d "${APP_DIR}/repo/.git" ]] && command -v git >/dev/null 2>&1; then
  log "Mirroring git checkout to ${APP_DIR}/repo for future 'san-wa update' runs..."
  git clone --no-hardlinks "${ROOT_DIR}" "${APP_DIR}/repo" >/dev/null 2>&1 || true
  if [[ -d "${APP_DIR}/repo/.git" ]]; then
    [[ -n "${REPO_URL}" ]] && git -C "${APP_DIR}/repo" remote set-url origin "${REPO_URL}" || true
    chown -R root:root "${APP_DIR}/repo"
    chmod 0750 "${APP_DIR}/repo"
  fi
fi

RELEASE_ID="init_$(date -u +%Y%m%d_%H%M%S)"
RELEASE_DIR="${APP_DIR}/releases/${RELEASE_ID}"
log "Creating initial release ${RELEASE_DIR}..."
mkdir -p "${RELEASE_DIR}"
tar -C "${ROOT_DIR}" --exclude='.git' --exclude='node_modules' --exclude='.next' --exclude='dist' --exclude='.env' -cf - . \
  | tar -C "${RELEASE_DIR}" -xf -
if [[ ! -f "${RELEASE_DIR}/pnpm-lock.yaml" && -f "${RELEASE_DIR}/infra/docker/pnpm-lock.snapshot.yaml" ]]; then
  cp "${RELEASE_DIR}/infra/docker/pnpm-lock.snapshot.yaml" "${RELEASE_DIR}/pnpm-lock.yaml"
  rm -f "${RELEASE_DIR}/infra/docker/pnpm-lock.snapshot.yaml"
fi
chown -R root:root "${RELEASE_DIR}"
chmod -R u+rwX,go+rX,go-w "${RELEASE_DIR}"
chmod 0750 "${RELEASE_DIR}"
ln -sfn "${APP_DIR}/shared/.env" "${RELEASE_DIR}/.env"

if [[ "${SKIP_START}" -eq 0 ]]; then
  up_flags=("${RELEASE_ID}")
  [[ "${BUILD_MODE}" == "local" ]] && up_flags+=(--build-local)
  /usr/local/sbin/san-wa up "${up_flags[@]}"
  /usr/local/sbin/san-wa seed "${RELEASE_ID}"
  /usr/local/sbin/san-wa doctor
fi

echo ""
echo "=============================================================="
echo "  SAN WhatsApp Gateway is installed!"
echo "=============================================================="
echo "  Dashboard URL  : https://${DOMAIN}"
echo "  Landing Page   : ${ENABLE_LANDING_PAGE}$([[ "${ENABLE_LANDING_PAGE}" == "true" ]] && echo " (public / -> console on /dashboard, login on /login)" || echo " (disabled -> / opens login/console)")"
echo "  Install Dir    : ${APP_DIR}"
echo "  Active Config  : /etc/san-wa/san-wa.conf"
echo "  Secrets File   : ${APP_DIR}/shared/.env (chmod 600)"
echo "  TLS Status     : ${TLS_STATUS}"
if [[ -n "${GENERATED_ADMIN_PASSWORD}" ]]; then
  echo ""
  echo "  Initial Administrator Credentials (save & rotate on /settings):"
  echo "    Email        : ${ADMIN_EMAIL}"
  if [[ "${NON_INTERACTIVE}" -eq 0 && -t 1 ]]; then
    echo "    Password     : ${GENERATED_ADMIN_PASSWORD}"
  else
    echo "    Password     : saved in ${APP_DIR}/shared/.env (root:root chmod 600)"
    echo "                   retrieve via: sudo grep '^ADMIN_SEED_PASSWORD=' ${APP_DIR}/shared/.env"
  fi
fi
if [[ "${PROXY_MODE}" == "existing" ]]; then
  echo ""
  echo "  Reverse Proxy Action Required (existing proxy mode):"
  echo "  Proxy https://${DOMAIN} -> http://127.0.0.1:${PROXY_PORT}"
  echo "  Ready-to-paste CloudPanel snippet:"
  sed "s/__PROXY_PORT__/${PROXY_PORT}/g" "${TEMPLATES_DIR}/cloudpanel-vhost-snippet.conf"
fi
echo ""
echo "  Day-2 Operations:"
echo "    sudo san-wa status | doctor | check-update | logs api 200 | update | backup | whats-new"
echo "    sudo san-wa reset-password --disable-2fa   (break-glass recovery)"
