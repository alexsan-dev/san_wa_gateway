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
    DEPLOY_TAG="${IMAGE_TAG:-latest}"
    if [[ ! "${DEPLOY_TAG}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ || "${DEPLOY_TAG}" == *".."* ]]; then
      echo "[deploy-vps] Error: Invalid IMAGE_TAG: ${DEPLOY_TAG}" >&2
      exit 1
    fi
    PREVIOUS_RELEASE="$(ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n $(printf '%q' "${REMOTE_CLI}") current-release" 2>/dev/null || true)"
    echo "[deploy-vps] Deploying GHCR tag '${DEPLOY_TAG}' on ${REMOTE}..."

    if ! ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n $(printf '%q' "${REMOTE_CLI}") update --tag $(printf '%q' "${DEPLOY_TAG}") </dev/null"; then
      echo "[deploy-vps] Deployment failed; attempting automatic rollback..." >&2
      if [ -n "${PREVIOUS_RELEASE}" ]; then
        ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n $(printf '%q' "${REMOTE_CLI}") rollback" || true
      fi
      exit 1
    fi

    echo "[deploy-vps] Checking live HTTPS health on https://${VPS_DOMAIN}/health..."
    for _ in $(seq 1 12); do
      STATUS="$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 "https://${VPS_DOMAIN}/health" || echo "000")"
      if [ "${STATUS}" = "200" ]; then
        curl -fsS --max-time 5 "https://${VPS_DOMAIN}/health" && echo ""
        echo "[deploy-vps] Tag ${DEPLOY_TAG} deployed cleanly."
        exit 0
      fi
      sleep 3
    done
    if [ -n "${PREVIOUS_RELEASE}" ]; then
      ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n $(printf '%q' "${REMOTE_CLI}") rollback" || true
    fi
    exit 1
    ;;
  rollback|restart|logs)
    quoted_args=""
    if (( $# > 0 )); then
      printf -v quoted_args ' %q' "$@"
    fi
    ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n $(printf '%q' "${REMOTE_CLI}") $(printf '%q' "${cmd}")${quoted_args}"
    ;;
  status|doctor|backup|seed)
    ssh "${SSH_OPTS[@]}" "${REMOTE}" "sudo -n $(printf '%q' "${REMOTE_CLI}") $(printf '%q' "${cmd}")"
    ;;
esac
