#!/usr/bin/env bash
set -euo pipefail

# Configure GitHub Actions secrets required for automated VPS deployment.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

if [ -f "${ROOT_DIR}/.env.deploy" ]; then
  set -a
  # shellcheck disable=SC1091
  source "${ROOT_DIR}/.env.deploy"
  set +a
fi

REPO=""
SSH_KEY_PATH="${SSH_KEY_PATH:-}"
VPS_HOST="${VPS_HOST:-}"
VPS_USER="${VPS_USER:-}"
VPS_PORT="${VPS_PORT:-22}"
VPS_DOMAIN="${VPS_DOMAIN:-}"

usage() {
  cat <<EOF
Usage: $0 --host <vps-host> --user <ssh-user> --domain <public-domain> [OPTIONS]

Options:
  --host <host>      VPS hostname or IP (or env VPS_HOST / .env.deploy)
  --user <user>      VPS deploy SSH username (or env VPS_USER / .env.deploy)
  --domain <domain>  Public HTTPS domain without scheme (or env VPS_DOMAIN / .env.deploy)
  --port <port>      SSH port (default: 22)
  --key <path>       Private SSH key path (auto-detects ~/.ssh/id_ed25519|id_rsa|id_ecdsa)
  --repo <owner/rep> Target GitHub repository (auto-detected via gh repo view)
  -h, --help         Show this help message and exit

Example:
  $0 --host your-vps.example.com --user deploy --domain wa.example.com --key ~/.ssh/id_ed25519
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help) usage; exit 0 ;;
    --repo) REPO="${2:-}"; shift 2 ;;
    --key) SSH_KEY_PATH="${2:-}"; shift 2 ;;
    --host) VPS_HOST="${2:-}"; shift 2 ;;
    --user) VPS_USER="${2:-}"; shift 2 ;;
    --port) VPS_PORT="${2:-}"; shift 2 ;;
    --domain) VPS_DOMAIN="${2:-}"; shift 2 ;;
    *)
      echo "[setup-gh-secrets] Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

for required in VPS_HOST VPS_USER VPS_DOMAIN; do
  if [ -z "${!required}" ]; then
    echo "[setup-gh-secrets] Error: missing required parameter ${required}." >&2
    usage >&2
    exit 1
  fi
done

if ! command -v gh >/dev/null 2>&1; then
  echo "[setup-gh-secrets] Error: 'gh' CLI not found." >&2
  exit 1
fi

gh auth status >/dev/null 2>&1 || {
  echo "[setup-gh-secrets] Please authenticate first: gh auth login" >&2
  exit 1
}

if [ -z "${REPO}" ]; then
  REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null || true)"
fi

if [ -z "${REPO}" ]; then
  echo "[setup-gh-secrets] Unable to detect GitHub repo. Pass --repo owner/repo-name." >&2
  exit 1
fi

if [ -z "${SSH_KEY_PATH}" ]; then
  for candidate in "${HOME}/.ssh/id_ed25519" "${HOME}/.ssh/id_rsa" "${HOME}/.ssh/id_ecdsa"; do
    if [ -f "${candidate}" ]; then
      SSH_KEY_PATH="${candidate}"
      break
    fi
  done
fi

if [ -z "${SSH_KEY_PATH}" ] || [ ! -f "${SSH_KEY_PATH}" ]; then
  echo "[setup-gh-secrets] Private SSH key not found. Pass --key /path/to/private_key" >&2
  exit 1
fi

echo "[setup-gh-secrets] Verifying SSH connectivity with ${SSH_KEY_PATH} -> ${VPS_USER}@${VPS_HOST}:${VPS_PORT}..."
ssh -i "${SSH_KEY_PATH}" -p "${VPS_PORT}" -o BatchMode=yes -o IdentitiesOnly=yes \
  "${VPS_USER}@${VPS_HOST}" "echo SSH_OK" >/dev/null

if ! ssh -i "${SSH_KEY_PATH}" -p "${VPS_PORT}" -o BatchMode=yes -o IdentitiesOnly=yes \
  "${VPS_USER}@${VPS_HOST}" "sudo -n /usr/local/sbin/san-wa-deploy app-dir" >/dev/null 2>&1; then
  echo "[setup-gh-secrets] WARNING: /usr/local/sbin/san-wa-deploy is not installed or not configured for ${VPS_USER}." >&2
  echo "[setup-gh-secrets] Run first: ./infra/scripts/provision-vps.sh --host ${VPS_HOST} --domain ${VPS_DOMAIN} --deploy-user ${VPS_USER} --deploy-key ${SSH_KEY_PATH}" >&2
fi

echo "[setup-gh-secrets] Setting GitHub Actions secrets in ${REPO}..."
gh secret set VPS_HOST --repo "${REPO}" --body "${VPS_HOST}"
gh secret set VPS_USER --repo "${REPO}" --body "${VPS_USER}"
gh secret set VPS_PORT --repo "${REPO}" --body "${VPS_PORT}"
gh secret set VPS_DOMAIN --repo "${REPO}" --body "${VPS_DOMAIN}"
gh secret set VPS_SSH_KEY --repo "${REPO}" < "${SSH_KEY_PATH}"

echo "[setup-gh-secrets] All secrets configured for ${REPO}."
gh secret list --repo "${REPO}"
