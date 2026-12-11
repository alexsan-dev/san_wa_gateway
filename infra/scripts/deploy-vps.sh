#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

if [ -f "${ROOT_DIR}/.env.deploy" ]; then
  set -a
  # shellcheck disable=SC1091
  source "${ROOT_DIR}/.env.deploy"
  set +a
fi

VPS_HOST="${VPS_HOST:-}"
VPS_USER="${VPS_USER:-}"
VPS_PORT="${VPS_PORT:-22}"
VPS_DOMAIN="${VPS_DOMAIN:-}"
SSH_KEY_PATH="${SSH_KEY_PATH:-}"

usage() {
  cat <<EOF
Usage: $0 {deploy|rollback [release]|restart [service]|status|backup|logs [service] [tail]|seed|doctor}

Required environment variables (or configure in gitignored .env.deploy):
  VPS_HOST      Target VPS hostname or IP (e.g. your-vps.example.com)
  VPS_USER      SSH deployment user on the VPS (e.g. deploy)
  VPS_DOMAIN    Public HTTPS domain for healthcheck (required for 'deploy', e.g. wa.example.com)
  VPS_PORT      SSH port (optional, default: 22)
  SSH_KEY_PATH  Path to private SSH key (optional, uses SSH agent/defaults if unset)

The application directory is read from the VPS wrapper:
  sudo /usr/local/sbin/san-wa-deploy app-dir
Configure it once with ./infra/scripts/provision-vps.sh (support CloudPanel via --app-dir).

Example:
  VPS_HOST=your-vps.example.com VPS_USER=deploy VPS_DOMAIN=wa.example.com \\
    $0 deploy
EOF
}

cmd="${1:-deploy}"
if [ "${cmd}" = "-h" ] || [ "${cmd}" = "--help" ] || [ "${cmd}" = "help" ]; then
  usage
  exit 0
fi
shift || true

case "${cmd}" in
  deploy|rollback|restart|status|backup|logs|seed|doctor) ;;
  *)
    usage >&2
    exit 1
    ;;
esac

if [ -z "${VPS_HOST}" ] || [ -z "${VPS_USER}" ]; then
  echo "[deploy-vps] Error: VPS_HOST and VPS_USER must be set (via environment or .env.deploy)." >&2
  usage >&2
  exit 1
fi

if [ "${cmd}" = "deploy" ] && [ -z "${VPS_DOMAIN}" ]; then
  echo "[deploy-vps] Error: VPS_DOMAIN must be set for 'deploy' (e.g. wa.example.com)." >&2
  usage >&2
  exit 1
fi

REMOTE="${VPS_USER}@${VPS_HOST}"
SSH_OPTS=(-p "${VPS_PORT}" -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=30)
printf -v RSYNC_SSH 'ssh -p %q' "${VPS_PORT}"
if [ -n "${SSH_KEY_PATH}" ]; then
  if [ ! -f "${SSH_KEY_PATH}" ]; then
    echo "[deploy-vps] Error: SSH_KEY_PATH not found: ${SSH_KEY_PATH}" >&2
    exit 1
  fi
  SSH_OPTS+=(-i "${SSH_KEY_PATH}" -o IdentitiesOnly=yes)
  printf -v RSYNC_SSH '%s -i %q -o IdentitiesOnly=yes' "${RSYNC_SSH}" "${SSH_KEY_PATH}"
fi

if [ "${cmd}" = "deploy" ] && ! command -v rsync >/dev/null 2>&1; then
  echo "[deploy-vps] Error: rsync is required for manual deployment (install rsync or use GitHub Actions)." >&2
  exit 1
fi

remote_app_dir() {
  ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy app-dir"
}

remote_current_release() {
  ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy current-release" 2>/dev/null || true
}

case "${cmd}" in
  deploy)
    RELEASE_ID="$(date -u +%Y%m%d_%H%M%S)"
    APP_DIR_ERR="$(mktemp)"
    if ! BASE_DIR="$(remote_app_dir 2>"${APP_DIR_ERR}")"; then
      echo "[deploy-vps] Error: unable to read the app directory from /usr/local/sbin/san-wa-deploy on ${REMOTE}." >&2
      sed 's/^/[deploy-vps] /' "${APP_DIR_ERR}" >&2 || true
      echo "[deploy-vps] Provision the VPS first: ./infra/scripts/provision-vps.sh --host ${VPS_HOST} --domain ${VPS_DOMAIN} --deploy-user ${VPS_USER}" >&2
      rm -f "${APP_DIR_ERR}"
      exit 1
    fi
    rm -f "${APP_DIR_ERR}"
    case "${BASE_DIR}" in
      /*) ;;
      *)
        echo "[deploy-vps] Error: invalid app directory returned by the VPS wrapper: ${BASE_DIR}" >&2
        exit 1
        ;;
    esac
    case "${BASE_DIR}" in
      /|*[!A-Za-z0-9._/-]*)
        echo "[deploy-vps] Error: invalid app directory returned by the VPS wrapper: ${BASE_DIR}" >&2
        exit 1
        ;;
    esac
    PREVIOUS_RELEASE="$(remote_current_release)"
    echo "[deploy-vps] Deploying release ${RELEASE_ID} to ${REMOTE}:${BASE_DIR}..."

    ssh "${SSH_OPTS[@]}" "${REMOTE}" \
      "mkdir -p '${BASE_DIR}/releases/${RELEASE_ID}' '${BASE_DIR}/shared' '${BASE_DIR}/backups/postgres'"

    rsync -az --delete \
      --exclude='node_modules' \
      --exclude='.pnpm-store' \
      --exclude='.git' \
      --exclude='.github' \
      --exclude='.agents' \
      --exclude='.next' \
      --exclude='dist' \
      --exclude='build' \
      --exclude='out' \
      --exclude='.turbo' \
      --exclude='coverage' \
      --exclude='test-results' \
      --exclude='playwright-report' \
      --exclude='design' \
      --exclude='roadmaps' \
      --include='.env.example' \
      --exclude='.env' \
      --exclude='.env.*' \
      --exclude='*.tsbuildinfo' \
      --exclude='*.log' \
      -e "${RSYNC_SSH}" \
      "${ROOT_DIR}/" "${REMOTE}:${BASE_DIR}/releases/${RELEASE_ID}/"

    if ! ssh "${SSH_OPTS[@]}" "${REMOTE}" bash -s <<EOF; then
      set -euo pipefail
      if [ ! -f "${BASE_DIR}/shared/.env" ]; then
        echo "[deploy-vps] Error: ${BASE_DIR}/shared/.env is missing on the VPS." >&2
        exit 1
      fi
      ln -sfn "${BASE_DIR}/shared/.env" "${BASE_DIR}/releases/${RELEASE_ID}/.env"
      sudo -n /usr/local/sbin/san-wa-deploy up "${RELEASE_ID}" </dev/null
EOF
      echo "[deploy-vps] Deployment failed — attempting automatic rollback..." >&2
      if [ -n "${PREVIOUS_RELEASE}" ]; then
        ssh "${SSH_OPTS[@]}" "${REMOTE}" \
          "sudo -n /usr/local/sbin/san-wa-deploy rollback '${PREVIOUS_RELEASE}'" || \
          echo "[deploy-vps] Automatic rollback failed. Run './infra/scripts/deploy-vps.sh rollback' manually." >&2
      else
        echo "[deploy-vps] No previous release available for rollback (first deployment)." >&2
      fi
      exit 1
    fi

    echo "[deploy-vps] Checking live HTTPS health on https://${VPS_DOMAIN}/health..."
    HEALTH_OK=0
    for i in $(seq 1 12); do
      STATUS="$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "https://${VPS_DOMAIN}/health" || true)"
      [ -n "${STATUS}" ] || STATUS="000"
      if [ "${STATUS}" = "200" ]; then
        curl -fsS --max-time 5 "https://${VPS_DOMAIN}/health"
        echo ""
        HEALTH_OK=1
        break
      fi
      echo "[deploy-vps] Attempt ${i}/12 -> HTTP ${STATUS}, waiting 3s..."
      sleep 3
    done
    if [ "${HEALTH_OK}" -ne 1 ]; then
      echo "" >&2
      echo "[deploy-vps] Public HTTPS probe failed (check DNS/TLS/reverse proxy)." >&2
      if [ -n "${PREVIOUS_RELEASE}" ]; then
        echo "[deploy-vps] Rolling back to ${PREVIOUS_RELEASE}..." >&2
        ssh "${SSH_OPTS[@]}" "${REMOTE}" \
          "sudo -n /usr/local/sbin/san-wa-deploy rollback '${PREVIOUS_RELEASE}'" || true
      fi
      exit 1
    fi
    echo "[deploy-vps] Release ${RELEASE_ID} deployed successfully."
    ;;

  rollback)
    target="${1:-}"
    if [ -n "${target}" ]; then
      case "${target}" in
        *[!A-Za-z0-9._-]*)
          echo "[deploy-vps] Error: invalid release identifier: ${target}" >&2
          exit 1
          ;;
      esac
      ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy rollback '${target}'"
    else
      ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy rollback"
    fi
    ;;

  status)
    ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy status"
    ;;

  doctor)
    ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy doctor"
    ;;

  backup)
    ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy backup"
    ;;

  seed)
    ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy seed"
    ;;

  logs)
    svc="${1:-api}"
    tail_n="${2:-100}"
    case "${svc}" in
      api|worker|dashboard|waha|postgres|redis|proxy) ;;
      *)
        echo "[deploy-vps] Error: unknown service: ${svc}" >&2
        exit 1
        ;;
    esac
    case "${tail_n}" in
      *[!0-9]*|'')
        echo "[deploy-vps] Error: invalid line count: ${tail_n}" >&2
        exit 1
        ;;
    esac
    ssh "${SSH_OPTS[@]}" "${REMOTE}" \
      "sudo -n /usr/local/sbin/san-wa-deploy logs '${svc}' '${tail_n}'"
    ;;

  restart)
    svc="${1:-}"
    if [ -n "${svc}" ]; then
      case "${svc}" in
        api|worker|dashboard|waha|postgres|redis|proxy) ;;
        *)
          echo "[deploy-vps] Error: unknown service: ${svc}" >&2
          exit 1
          ;;
      esac
      ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy restart '${svc}'"
    else
      ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n /usr/local/sbin/san-wa-deploy restart"
    fi
    ;;
esac
