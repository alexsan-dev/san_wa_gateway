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

Optional workstation helper for pushing a local working tree to a VPS.
Note: For server-first updates on the VPS directly, run: sudo san-wa update

Required environment variables (or configure in gitignored .env.deploy):
  VPS_HOST      Target VPS hostname or IP (e.g. your-vps.example.com)
  VPS_USER      SSH deployment user on the VPS (e.g. deploy)
  VPS_DOMAIN    Public HTTPS domain for healthcheck (required for 'deploy', e.g. wa.example.com)
  VPS_PORT      SSH port (optional, default: 22)
  SSH_KEY_PATH  Path to private SSH key (optional, uses SSH agent/defaults if unset)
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
  *) usage >&2; exit 1 ;;
esac

if [ -z "${VPS_HOST}" ] || [ -z "${VPS_USER}" ]; then
  echo "[deploy-vps] Error: VPS_HOST and VPS_USER must be set." >&2
  exit 1
fi
if [ "${cmd}" = "deploy" ] && [ -z "${VPS_DOMAIN}" ]; then
  echo "[deploy-vps] Error: VPS_DOMAIN must be set for 'deploy'." >&2
  exit 1
fi

REMOTE="${VPS_USER}@${VPS_HOST}"
SSH_OPTS=(-p "${VPS_PORT}" -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=30)
printf -v RSYNC_SSH 'ssh -p %q' "${VPS_PORT}"
if [ -n "${SSH_KEY_PATH}" ]; then
  [ -f "${SSH_KEY_PATH}" ] || { echo "[deploy-vps] Error: SSH_KEY_PATH not found: ${SSH_KEY_PATH}" >&2; exit 1; }
  SSH_OPTS+=(-i "${SSH_KEY_PATH}" -o IdentitiesOnly=yes)
  printf -v RSYNC_SSH '%s -i %q -o IdentitiesOnly=yes' "${RSYNC_SSH}" "${SSH_KEY_PATH}"
fi

resolve_remote_cli() {
  ssh "${SSH_OPTS[@]}" "${REMOTE}" 'if [ -x /usr/local/sbin/san-wa ]; then echo /usr/local/sbin/san-wa; else echo /usr/local/sbin/san-wa-deploy; fi'
}

REMOTE_CLI="$(resolve_remote_cli)"

case "${cmd}" in
  deploy)
    command -v rsync >/dev/null 2>&1 || { echo "[deploy-vps] Error: rsync is required." >&2; exit 1; }
    RELEASE_ID="$(date -u +%Y%m%d_%H%M%S)"
    BASE_DIR="$(ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n '${REMOTE_CLI}' app-dir")"
    PREVIOUS_RELEASE="$(ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n '${REMOTE_CLI}' current-release" 2>/dev/null || true)"
    echo "[deploy-vps] Deploying release ${RELEASE_ID} to ${REMOTE}:${BASE_DIR}..."

    ssh "${SSH_OPTS[@]}" "${REMOTE}" "mkdir -p '${BASE_DIR}/releases/${RELEASE_ID}' '${BASE_DIR}/shared' '${BASE_DIR}/backups/postgres'"
    rsync -az --delete \
      --exclude='node_modules' --exclude='.pnpm-store' --exclude='.git' --exclude='.github' \
      --exclude='.agents' --exclude='.next' --exclude='dist' --exclude='build' --exclude='out' \
      --exclude='.turbo' --exclude='coverage' --exclude='test-results' --exclude='playwright-report' \
      --exclude='design' --exclude='roadmaps' --include='.env.example' --exclude='.env' --exclude='.env.*' \
      --exclude='*.tsbuildinfo' --exclude='*.log' \
      -e "${RSYNC_SSH}" "${ROOT_DIR}/" "${REMOTE}:${BASE_DIR}/releases/${RELEASE_ID}/"

    if ! ssh "${SSH_OPTS[@]}" "${REMOTE}" bash -s <<EOF; then
      set -euo pipefail
      ln -sfn "${BASE_DIR}/shared/.env" "${BASE_DIR}/releases/${RELEASE_ID}/.env"
      sudo -n "${REMOTE_CLI}" up "${RELEASE_ID}" --build-local </dev/null
EOF
      echo "[deploy-vps] Deployment failed; attempting automatic rollback..." >&2
      [ -n "${PREVIOUS_RELEASE}" ] && ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n '${REMOTE_CLI}' rollback '${PREVIOUS_RELEASE}'" || true
      exit 1
    fi

    echo "[deploy-vps] Checking live HTTPS health on https://${VPS_DOMAIN}/health..."
    for _ in $(seq 1 12); do
      STATUS="$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "https://${VPS_DOMAIN}/health" || echo "000")"
      if [ "${STATUS}" = "200" ]; then
        curl -fsS --max-time 5 "https://${VPS_DOMAIN}/health" && echo ""
        echo "[deploy-vps] Release ${RELEASE_ID} deployed cleanly."
        exit 0
      fi
      sleep 3
    done
    [ -n "${PREVIOUS_RELEASE}" ] && ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n '${REMOTE_CLI}' rollback '${PREVIOUS_RELEASE}'" || true
    exit 1
    ;;
  rollback|restart|logs)
    printf -v quoted_args ' %q' "$@"
    ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n '${REMOTE_CLI}' '${cmd}'${quoted_args}"
    ;;
  status|doctor|backup|seed)
    ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n '${REMOTE_CLI}' '${cmd}'"
    ;;
esac
