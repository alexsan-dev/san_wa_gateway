#!/usr/bin/env bash
# SAN WhatsApp Gateway — provisionnement d'un VPS Ubuntu/Debian depuis votre poste.
#
# Rend les secrets de production, installe le wrapper root, le service systemd,
# le cron de sauvegarde, le sudoers restreint et (optionnellement) Nginx + TLS.
# Idempotent : les secrets existants et les releases ne sont jamais écrasés.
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
KEEP_RELEASES="5"
BACKUP_RETENTION_DAYS="7"
SKIP_NGINX=0
TLS_EMAIL=""
INSTALL_DOCKER=0
DRY_RUN=0
RESET_ENV=0
APP_DIR_EXPLICIT=0
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
ENV_EXISTED=0
REMOTE_TMP=""

log() { printf '[provision-vps] %s\n' "$*"; }
warn() { printf '[provision-vps] ATTENTION: %s\n' "$*" >&2; }
die() { printf '[provision-vps] ERREUR: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage: provision-vps.sh --host <vps> --domain <domaine> [OPTIONS]

Options :
  --host <host>              Hôte SSH du VPS (IP ou FQDN)
  --domain <domain>          Domaine public HTTPS (ex: wa.example.com)
  --deploy-user <name>       Compte SSH de déploiement (défaut: san-wa)
  --root-user <name>         Compte SSH d'administration (défaut: root)
  --port <port>              Port SSH (défaut: 22)
  --deploy-key <path>        Clé SSH privée du compte deploy (auto-détection)
  --root-key <path>          Clé SSH privée du compte root (défaut: agent/ssh)
  --app-dir <path>           Répertoire applicatif (défaut: home du compte deploy)
                             CloudPanel: /home/<user>/htdocs/<domaine>
  --admin-email <email>      E-mail admin initial (défaut: admin@<domain>)
  --admin-password <pass>    Mot de passe admin initial (généré si absent)
  --keep-releases <n>        Releases conservées (défaut: 5)
  --backup-retention <days>  Rétention backups (défaut: 7)
  --skip-nginx               Ne pas installer Nginx (CloudPanel, cPanel…)
  --tls-email <email>        Certificat Let's Encrypt via Certbot
  --install-docker           Installe Docker + Compose si absent
  --reset-env                Remplace shared/.env (sauvegarde .bak) — bases vides uniquement
  --dry-run                  Valide et affiche le plan sans contacter le VPS
  -h, --help                 Affiche cette aide

Sans --app-dir, le script détecte un shared/.env existant dans le home du
compte deploy (y compris /home/<user>/htdocs/<domaine>) et conserve ses secrets.

Exemple minimal :
  ./infra/scripts/provision-vps.sh \
    --host your-vps.example.com --domain wa.example.com \
    --deploy-user san-wa --admin-email admin@example.com \
    --install-docker --tls-email admin@example.com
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
    --app-dir) APP_DIR="${2:-}"; APP_DIR_EXPLICIT=1; shift 2 ;;
    --admin-email) ADMIN_EMAIL="${2:-}"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD="${2:-}"; shift 2 ;;
    --keep-releases) KEEP_RELEASES="${2:-}"; shift 2 ;;
    --backup-retention) BACKUP_RETENTION_DAYS="${2:-}"; shift 2 ;;
    --skip-nginx) SKIP_NGINX=1; shift ;;
    --tls-email) TLS_EMAIL="${2:-}"; shift 2 ;;
    --install-docker) INSTALL_DOCKER=1; shift ;;
    --reset-env) RESET_ENV=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Argument inconnu : $1" ;;
  esac
done

[[ -n "${HOST}" ]] || { usage >&2; die "--host est obligatoire."; }
[[ -n "${DOMAIN}" ]] || { usage >&2; die "--domain est obligatoire."; }
[[ "${HOST}" =~ ^[A-Za-z0-9._:-]+$ ]] || die "Hôte invalide : ${HOST}"
[[ "${ROOT_USER}" =~ ^[a-z_][a-z0-9_-]*$ ]] || die "Compte root invalide : ${ROOT_USER}"
[[ "${DEPLOY_USER}" =~ ^[a-z_][a-z0-9_-]*$ ]] || die "Compte deploy invalide : ${DEPLOY_USER}"
[[ "${DEPLOY_USER}" != "root" ]] || die "Le compte deploy ne doit pas être root."
[[ "${DOMAIN}" =~ ^[A-Za-z0-9.-]+$ ]] || die "Domaine invalide : ${DOMAIN}"
[[ "${SSH_PORT}" =~ ^[0-9]+$ ]] || die "Port SSH invalide : ${SSH_PORT}"
[[ "${KEEP_RELEASES}" =~ ^[0-9]+$ ]] || die "--keep-releases doit être un entier."
[[ "${BACKUP_RETENTION_DAYS}" =~ ^[0-9]+$ ]] || die "--backup-retention doit être un entier."
[[ -n "${ADMIN_EMAIL}" ]] || ADMIN_EMAIL="admin@${DOMAIN}"
EMAIL_REGEX='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
[[ "${ADMIN_EMAIL}" =~ ${EMAIL_REGEX} ]] || die "E-mail admin invalide : ${ADMIN_EMAIL}"
if [[ -n "${TLS_EMAIL}" && ! "${TLS_EMAIL}" =~ ${EMAIL_REGEX} ]]; then
  die "E-mail TLS invalide : ${TLS_EMAIL}"
fi
if [[ -n "${ADMIN_PASSWORD}" ]]; then
  [[ "${ADMIN_PASSWORD}" =~ ^[A-Za-z0-9._@%+=!-]+$ ]] || die "--admin-password ne doit contenir que des caractères alphanumériques ou ._@%+=!-"
  (( ${#ADMIN_PASSWORD} >= 12 )) || die "--admin-password doit contenir au moins 12 caractères."
fi
if [[ "${RESET_ENV}" -eq 1 ]]; then
  warn "--reset-env régénère shared/.env. N'utilisez cette option que si la base PostgreSQL est vide ou si vous acceptez de resynchroniser son mot de passe."
fi
if [[ -n "${APP_DIR}" ]]; then
  while [[ "${APP_DIR}" == */ && "${APP_DIR}" != "/" ]]; do
    APP_DIR="${APP_DIR%/}"
  done
  [[ "${APP_DIR}" = /* ]] || die "--app-dir doit être un chemin absolu."
  [[ "${APP_DIR}" != "/" ]] || die "--app-dir ne peut pas être /."
  [[ "${APP_DIR}" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "--app-dir contient des caractères non supportés."
  case "/${APP_DIR}/" in
    */../*|*/./*) die "--app-dir ne doit contenir ni '..' ni '.'." ;;
  esac
fi

for required in ssh tar openssl; do
  command -v "${required}" >/dev/null 2>&1 || die "Commande requise absente : ${required}"
done

if [[ -z "${DEPLOY_KEY}" ]]; then
  for candidate in "${HOME}/.ssh/id_ed25519" "${HOME}/.ssh/id_ecdsa" "${HOME}/.ssh/id_rsa"; do
    if [[ -f "${candidate}" ]]; then
      DEPLOY_KEY="${candidate}"
      break
    fi
  done
fi
[[ -n "${DEPLOY_KEY}" && -f "${DEPLOY_KEY}" ]] || die "Clé SSH deploy introuvable. Utilisez --deploy-key."
[[ -f "${DEPLOY_KEY}.pub" ]] || die "Clé publique introuvable : ${DEPLOY_KEY}.pub"

for asset in san-wa-deploy san-wa.service san-wa-backup.cron nginx-site.conf.template bootstrap-vps.sh; do
  [[ -f "${ASSETS_DIR}/${asset}" ]] || die "Asset manquant : ${ASSETS_DIR}/${asset}"
done

render_env() {
  local output="$1"
  local postgres_password="$2"
  local waha_api_key="$3"
  local waha_webhook_secret="$4"
  local encryption_key="$5"
  local admin_password="$6"
  sed \
    -e "s|__POSTGRES_PASSWORD__|${postgres_password}|g" \
    -e "s|__WAHA_API_KEY__|${waha_api_key}|g" \
    -e "s|__WAHA_WEBHOOK_SECRET__|${waha_webhook_secret}|g" \
    -e "s|__ENCRYPTION_KEY__|${encryption_key}|g" \
    -e "s|__DOMAIN__|${DOMAIN}|g" \
    -e "s|__ADMIN_EMAIL__|${ADMIN_EMAIL}|g" \
    -e "s|__ADMIN_PASSWORD__|${admin_password}|g" \
    "${ROOT_DIR}/.env.production.example" > "${output}"
  chmod 600 "${output}"
}

if [[ -z "${ADMIN_PASSWORD}" ]]; then
  ADMIN_PASSWORD="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | cut -c1-24)"
fi
POSTGRES_PASSWORD="$(openssl rand -hex 24)"
WAHA_API_KEY="$(openssl rand -hex 24)"
WAHA_WEBHOOK_SECRET="$(openssl rand -hex 32)"
ENCRYPTION_KEY="$(openssl rand -hex 32)"

ROOT_SSH_OPTS=(-p "${SSH_PORT}" -o BatchMode=yes -o ConnectTimeout=15 -o ServerAliveInterval=30)
if [[ -n "${ROOT_KEY}" ]]; then
  ROOT_SSH_OPTS+=(-i "${ROOT_KEY}" -o IdentitiesOnly=yes)
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/san-wa-provision.XXXXXX")"
REMOTE_PRIV=""
cleanup() {
  if [[ -n "${REMOTE_TMP}" ]]; then
    ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" \
      "${REMOTE_PRIV:+${REMOTE_PRIV} }rm -rf '${REMOTE_TMP}'" >/dev/null 2>&1 || true
  fi
  rm -rf "${TMP_DIR}"
}
trap cleanup EXIT

cp "${ASSETS_DIR}/san-wa-deploy" "${ASSETS_DIR}/san-wa.service" \
  "${ASSETS_DIR}/san-wa-backup.cron" "${ASSETS_DIR}/nginx-site.conf.template" \
  "${ASSETS_DIR}/bootstrap-vps.sh" "${TMP_DIR}/"
cp "${DEPLOY_KEY}.pub" "${TMP_DIR}/deploy_key.pub"
render_env "${TMP_DIR}/production.env" "${POSTGRES_PASSWORD}" "${WAHA_API_KEY}" \
  "${WAHA_WEBHOOK_SECRET}" "${ENCRYPTION_KEY}" "${ADMIN_PASSWORD}"

if [[ "${DRY_RUN}" -eq 1 ]]; then
  log "DRY RUN — aucune connexion SSH, aucune modification."
  log "Cible            : ${ROOT_USER}@${HOST}:${SSH_PORT}"
  log "Compte deploy    : ${DEPLOY_USER}"
  log "Domaine          : ${DOMAIN}"
  log "APP_DIR          : ${APP_DIR:-<home du compte deploy>}"
  log "E-mail admin     : ${ADMIN_EMAIL}"
  log "Nginx / TLS      : $([[ "${SKIP_NGINX}" -eq 1 ]] && echo "ignoré" || echo "Nginx")$([[ -n "${TLS_EMAIL}" ]] && echo " + Certbot")"
  log "Docker           : $([[ "${INSTALL_DOCKER}" -eq 1 ]] && echo "installation si absent" || echo "doit être présent")"
  log "Secrets générés  : production.env (valeurs masquées ci-dessous)"
  log "Reset secrets    : $([[ "${RESET_ENV}" -eq 1 ]] && echo "oui (sauvegarde .bak)" || echo "non")"
  sed -E 's/^(POSTGRES_PASSWORD|DATABASE_URL|WAHA_API_KEY|WAHA_WEBHOOK_SECRET|ENCRYPTION_KEY|ADMIN_SEED_PASSWORD)=.*$/\1=<redacted>/' \
    "${TMP_DIR}/production.env"
  dry_run_args=(
    --dry-run
    --deploy-user "${DEPLOY_USER}"
    --domain "${DOMAIN}"
    --app-dir "${APP_DIR:-/home/${DEPLOY_USER}}"
    --keep-releases "${KEEP_RELEASES}"
    --backup-retention "${BACKUP_RETENTION_DAYS}"
    --env-file "${TMP_DIR}/production.env"
    --deploy-pubkey "${TMP_DIR}/deploy_key.pub"
  )
  if [[ "${SKIP_NGINX}" -eq 1 ]]; then
    dry_run_args+=(--skip-nginx)
  fi
  if [[ -n "${TLS_EMAIL}" ]]; then
    dry_run_args+=(--tls-email "${TLS_EMAIL}")
  fi
  if [[ "${INSTALL_DOCKER}" -eq 1 ]]; then
    dry_run_args+=(--install-docker)
  fi
  if [[ "${RESET_ENV}" -eq 1 ]]; then
    dry_run_args+=(--reset-env)
  fi
  bash "${TMP_DIR}/bootstrap-vps.sh" "${dry_run_args[@]}"
  log "Dry run terminé."
  exit 0
fi

log "Connexion SSH à ${ROOT_USER}@${HOST}:${SSH_PORT}..."
ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" "true" >/dev/null \
  || die "Connexion SSH impossible. Vérifiez l'hôte, le port et la clé root."

REMOTE_PRIV=""
REMOTE_UID="$(ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" 'id -u')"
if [[ "${REMOTE_UID}" != "0" ]]; then
  ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" 'sudo -n true' >/dev/null \
    || die "${ROOT_USER} n'est pas root et ne dispose pas de sudo sans mot de passe."
  REMOTE_PRIV="sudo -n"
fi

DEPLOY_HOME="$(ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" \
  "getent passwd '${DEPLOY_USER}' 2>/dev/null | cut -d: -f6" || true)"
DEPLOY_HOME="${DEPLOY_HOME:-/home/${DEPLOY_USER}}"

REMOTE_ENV_DIRS="$(ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" \
  "find '${DEPLOY_HOME}' -maxdepth 4 -type f -path '*/shared/.env' -printf '%h\n' 2>/dev/null | sed 's#/shared\$##' | sort -u" 2>/dev/null || true)"

if [[ -z "${APP_DIR}" ]]; then
  if printf '%s\n' "${REMOTE_ENV_DIRS}" | grep -Fxq "${DEPLOY_HOME}/htdocs/${DOMAIN}"; then
    APP_DIR="${DEPLOY_HOME}/htdocs/${DOMAIN}"
    log "Secrets existants détectés (CloudPanel) : ${APP_DIR}"
  elif printf '%s\n' "${REMOTE_ENV_DIRS}" | grep -Fxq "${DEPLOY_HOME}"; then
    APP_DIR="${DEPLOY_HOME}"
    log "Secrets existants détectés : ${APP_DIR}"
  else
    env_dir_count="$(printf '%s\n' "${REMOTE_ENV_DIRS}" | sed '/^$/d' | wc -l | tr -d ' ')"
    if [[ "${env_dir_count}" == "1" ]]; then
      APP_DIR="$(printf '%s\n' "${REMOTE_ENV_DIRS}" | sed '/^$/d')"
      log "Secrets existants détectés : ${APP_DIR}"
    elif [[ "${env_dir_count}" -gt 1 ]]; then
      echo "[provision-vps] ERREUR: plusieurs répertoires applicatifs détectés :" >&2
      printf '%s\n' "${REMOTE_ENV_DIRS}" | sed 's/^/  /' >&2
      die "Relancez avec --app-dir <chemin> pour choisir explicitement."
    else
      APP_DIR="${DEPLOY_HOME}"
      log "Aucun secret existant détecté : utilisation de ${APP_DIR}"
    fi
  fi
else
  if [[ -n "${REMOTE_ENV_DIRS}" ]] && ! printf '%s\n' "${REMOTE_ENV_DIRS}" | grep -Fxq "${APP_DIR}"; then
    warn "Des secrets existent dans un autre répertoire que ${APP_DIR} :"
    printf '%s\n' "${REMOTE_ENV_DIRS}" | sed 's/^/  /' >&2
    warn "Ils ne seront pas migrés. Copiez shared/.env vers ${APP_DIR}/shared/ ou utilisez le même --app-dir."
  fi
fi
[[ "${APP_DIR}" = /* ]] || die "Répertoire applicatif distant invalide : ${APP_DIR}"
[[ "${APP_DIR}" != "/" ]] || die "Répertoire applicatif distant invalide : /"

if ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" \
  "${REMOTE_PRIV:+${REMOTE_PRIV} }test -f '${APP_DIR}/shared/.env'" >/dev/null 2>&1; then
  ENV_EXISTED=1
fi

REMOTE_TMP="/tmp/san-wa-provision-$(date -u +%Y%m%d_%H%M%S)_$$"
log "Transfert des assets vers ${REMOTE_TMP}..."
tar -C "${TMP_DIR}" -czf - . | ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" \
  "install -d -m 700 '${REMOTE_TMP}' && tar -xzf - -C '${REMOTE_TMP}'" \
  || die "Transfert des assets impossible."

remote_args=(
  --deploy-user "${DEPLOY_USER}"
  --domain "${DOMAIN}"
  --app-dir "${APP_DIR}"
  --keep-releases "${KEEP_RELEASES}"
  --backup-retention "${BACKUP_RETENTION_DAYS}"
  --env-file "${REMOTE_TMP}/production.env"
  --deploy-pubkey "${REMOTE_TMP}/deploy_key.pub"
)
if [[ "${SKIP_NGINX}" -eq 1 ]]; then
  remote_args+=(--skip-nginx)
fi
if [[ -n "${TLS_EMAIL}" ]]; then
  remote_args+=(--tls-email "${TLS_EMAIL}")
fi
if [[ "${INSTALL_DOCKER}" -eq 1 ]]; then
  remote_args+=(--install-docker)
fi
if [[ "${RESET_ENV}" -eq 1 ]]; then
  remote_args+=(--reset-env)
fi
printf -v quoted_args '%q ' "${remote_args[@]}"

log "Exécution du bootstrap sur le VPS..."
remote_cmd="bash '${REMOTE_TMP}/bootstrap-vps.sh' ${quoted_args}"
if [[ -n "${REMOTE_PRIV}" ]]; then
  remote_cmd="${REMOTE_PRIV} ${remote_cmd}"
fi
ssh "${ROOT_SSH_OPTS[@]}" "${ROOT_USER}@${HOST}" "${remote_cmd}"

cat <<EOF

[provision-vps] Provisionnement terminé avec succès.
  APP_DIR          : ${APP_DIR}
  Secrets          : ${APP_DIR}/shared/.env
  Configuration    : /etc/san-wa/gateway.conf
  Wrapper          : /usr/local/sbin/san-wa-deploy

Prochaines étapes :
  1. Configurez les secrets GitHub :
     ./infra/scripts/setup-gh-secrets.sh --host ${HOST} --user ${DEPLOY_USER} --domain ${DOMAIN} --key ${DEPLOY_KEY}
  2. Déployez : git push origin main (ou ./infra/scripts/deploy-vps.sh deploy)
  3. Créez l'admin : ./infra/scripts/deploy-vps.sh seed
  4. Vérifiez : ./infra/scripts/deploy-vps.sh status && ./infra/scripts/deploy-vps.sh doctor
EOF

if [[ "${ENV_EXISTED}" -eq 1 && "${RESET_ENV}" -eq 0 ]]; then
  warn "Le fichier shared/.env existait déjà : il a été conservé (aucun secret modifié)."
else
  cat <<EOF

[provision-vps] Identifiants admin initiaux (à conserver dans votre gestionnaire de mots de passe) :
  E-mail       : ${ADMIN_EMAIL}
  Mot de passe : ${ADMIN_PASSWORD}
  Ces valeurs sont également dans ${APP_DIR}/shared/.env (chmod 600).
EOF
fi
