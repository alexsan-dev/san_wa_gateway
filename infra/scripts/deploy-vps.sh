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

usage() {
  cat <<EOF
Usage: $0 {deploy|rollback [release]|status|backup|logs [service] [tail]}

Required environment variables (or configure in gitignored .env.deploy):
  VPS_HOST    Target VPS hostname or IP (e.g. your-vps.example.com)
  VPS_USER    SSH deployment user on the VPS (e.g. deploy)
  VPS_DOMAIN  Public HTTPS domain for healthcheck (required for 'deploy', e.g. wa.example.com)
  VPS_PORT    SSH port (optional, default: 22)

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
  deploy|rollback|status|backup|logs) ;;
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

case "${cmd}" in
  deploy)
    RELEASE_ID="$(date -u +%Y%m%d_%H%M%S)"
    echo "[deploy-vps] Deploying release ${RELEASE_ID} to ${REMOTE}..."

    ssh -p "${VPS_PORT}" -o BatchMode=yes "${REMOTE}" \
      "mkdir -p /home/${VPS_USER}/releases/${RELEASE_ID} /home/${VPS_USER}/shared /home/${VPS_USER}/backups/postgres"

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
      "${ROOT_DIR}/" "${REMOTE}:/home/${VPS_USER}/releases/${RELEASE_ID}/"

    if ! ssh -p "${VPS_PORT}" -o BatchMode=yes "${REMOTE}" bash -s <<EOF; then
      set -euo pipefail
      if [ ! -f "/home/${VPS_USER}/shared/.env" ]; then
        echo "[deploy-vps] Error: /home/${VPS_USER}/shared/.env is missing on the VPS." >&2
        exit 1
      fi
      ln -sfn "/home/${VPS_USER}/shared/.env" "/home/${VPS_USER}/releases/${RELEASE_ID}/.env"
      ln -sfn "/home/${VPS_USER}/releases/${RELEASE_ID}" "/home/${VPS_USER}/current"
      sudo /usr/local/sbin/san-wa-deploy up
      cd "/home/${VPS_USER}/releases" && ls -1dt */ | tail -n +6 | xargs -r rm -rf
EOF
      echo "[deploy-vps] Deployment failed — attempting automatic rollback..." >&2
      ssh -p "${VPS_PORT}" -o BatchMode=yes "${REMOTE}" "sudo /usr/local/sbin/san-wa-deploy rollback" || true
      exit 1
    fi

    echo "[deploy-vps] Checking live HTTPS health on https://${VPS_DOMAIN}/health..."
    curl -fsS --max-time 10 "https://${VPS_DOMAIN}/health" || {
      echo "[deploy-vps] Public HTTPS probe unavailable (check DNS/TLS certificate)." >&2
      exit 1
    }
    echo ""
    echo "[deploy-vps] Release ${RELEASE_ID} deployed successfully."
    ;;

  rollback)
    target="${1:-}"
    ssh -p "${VPS_PORT}" -o BatchMode=yes "${REMOTE}" \
      "sudo /usr/local/sbin/san-wa-deploy rollback ${target}"
    ;;

  status)
    ssh -p "${VPS_PORT}" -o BatchMode=yes "${REMOTE}" "sudo /usr/local/sbin/san-wa-deploy status"
    ;;

  backup)
    ssh -p "${VPS_PORT}" -o BatchMode=yes "${REMOTE}" "sudo /usr/local/sbin/san-wa-deploy backup"
    ;;

  logs)
    svc="${1:-api}"
    tail_n="${2:-100}"
    ssh -p "${VPS_PORT}" -o BatchMode=yes "${REMOTE}" \
      "sudo /usr/local/sbin/san-wa-deploy logs ${svc} ${tail_n}"
    ;;
esac
