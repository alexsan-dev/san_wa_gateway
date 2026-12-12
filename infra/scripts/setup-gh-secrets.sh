#!/usr/bin/env bash
set -euo pipefail
# Optional helper: configure GitHub Actions secrets for automated CI/CD VPS deployment.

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
  --host <host>      VPS hostname or IP (or VPS_HOST / .env.deploy)
  --user <user>      VPS deploy SSH username (or VPS_USER / .env.deploy)
  --domain <domain>  Public HTTPS domain without scheme (or VPS_DOMAIN / .env.deploy)
  --port <port>      SSH port (default: 22)
  --key <path>       Private SSH key path (auto-detects ~/.ssh/id_ed25519)
  --repo <owner/rep> Target GitHub repository (auto-detected via gh repo view)
  -h, --help         Show help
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
    *) echo "[setup-gh-secrets] Unknown argument: $1" >&2; exit 1 ;;
  esac
done

for required in VPS_HOST VPS_USER VPS_DOMAIN; do
  [ -n "${!required}" ] || { echo "[setup-gh-secrets] Error: missing ${required}." >&2; exit 1; }
done

command -v gh >/dev/null 2>&1 || { echo "[setup-gh-secrets] Error: 'gh' CLI not found." >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "[setup-gh-secrets] Authenticate first: gh auth login" >&2; exit 1; }
[ -n "${REPO}" ] || REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null || true)"
[ -n "${REPO}" ] || { echo "[setup-gh-secrets] Pass --repo owner/repo." >&2; exit 1; }

if [ -z "${SSH_KEY_PATH}" ]; then
  for candidate in "${HOME}/.ssh/id_ed25519" "${HOME}/.ssh/id_ecdsa" "${HOME}/.ssh/id_rsa"; do
    [ -f "${candidate}" ] && { SSH_KEY_PATH="${candidate}"; break; }
  done
fi
[ -n "${SSH_KEY_PATH}" ] && [ -f "${SSH_KEY_PATH}" ] || { echo "[setup-gh-secrets] SSH key not found (--key)." >&2; exit 1; }

echo "[setup-gh-secrets] Verifying SSH connectivity to ${VPS_USER}@${VPS_HOST}:${VPS_PORT}..."
ssh -i "${SSH_KEY_PATH}" -p "${VPS_PORT}" -o BatchMode=yes -o IdentitiesOnly=yes \
  "${VPS_USER}@${VPS_HOST}" "echo SSH_OK" >/dev/null

if ! ssh -i "${SSH_KEY_PATH}" -p "${VPS_PORT}" -o BatchMode=yes -o IdentitiesOnly=yes \
  "${VPS_USER}@${VPS_HOST}" "sudo -n /usr/local/sbin/san-wa app-dir" >/dev/null 2>&1; then
  echo "[setup-gh-secrets] WARNING: /usr/local/sbin/san-wa not installed on VPS yet." >&2
fi

gh secret set VPS_HOST --repo "${REPO}" --body "${VPS_HOST}"
gh secret set VPS_USER --repo "${REPO}" --body "${VPS_USER}"
gh secret set VPS_PORT --repo "${REPO}" --body "${VPS_PORT}"
gh secret set VPS_DOMAIN --repo "${REPO}" --body "${VPS_DOMAIN}"
gh secret set VPS_SSH_KEY --repo "${REPO}" < "${SSH_KEY_PATH}"
echo "[setup-gh-secrets] Secrets configured for ${REPO}."
gh secret list --repo "${REPO}"
