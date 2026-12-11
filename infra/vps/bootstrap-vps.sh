#!/usr/bin/env bash
# SAN WhatsApp Gateway — idempotent VPS bootstrap (à exécuter en root sur le VPS).
#
# Installe : utilisateur de déploiement, arborescence releases/shared/backups,
# wrapper /usr/local/sbin/san-wa-deploy, configuration /etc/san-wa/gateway.conf,
# unité systemd, cron de sauvegarde, sudoers restreint et vhost Nginx optionnel.
#
# Utilisation recommandée depuis votre poste :
#   ./infra/scripts/provision-vps.sh --host <vps> --domain <domaine> --deploy-user <utilisateur>
#
# Utilisation directe sur le VPS (dépôt cloné) :
#   sudo ./infra/vps/bootstrap-vps.sh --deploy-user san-wa --domain wa.example.com
set -euo pipefail
IFS=$'\n\t'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

DEPLOY_USER="san-wa"
DOMAIN=""
APP_DIR=""
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
KEEP_RELEASES="5"
BACKUP_RETENTION_DAYS="7"
SKIP_NGINX=0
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
warn() { printf '[bootstrap-vps] ATTENTION: %s\n' "$*" >&2; }
die() { printf '[bootstrap-vps] ERREUR: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage: bootstrap-vps.sh --domain <domaine> [OPTIONS]

Options :
  --deploy-user <name>       Compte SSH de déploiement (défaut: san-wa, interdit: root)
  --domain <domain>          Domaine public HTTPS (ex: wa.example.com)
  --app-dir <path>           Répertoire applicatif (défaut: home du compte deploy)
                             Ex. CloudPanel: /home/<user>/htdocs/<domaine>
  --admin-email <email>      E-mail admin initial (défaut: admin@<domaine>)
  --admin-password <pass>    Mot de passe admin initial (généré si absent, >= 12 car.)
  --keep-releases <n>        Nombre de releases conservées (défaut: 5)
  --backup-retention <days>  Rétention des dumps PostgreSQL (défaut: 7)
  --skip-nginx               Ne pas installer/configurer Nginx (CloudPanel, cPanel…)
  --tls-email <email>        Émet un certificat Let's Encrypt via Certbot
  --install-docker           Installe Docker Engine + Compose si absent
  --env-file <path>          Fichier .env de production à installer (défaut: production.env)
  --deploy-pubkey <path>     Clé SSH publique du compte deploy (défaut: deploy_key.pub)
  --reset-env                Remplace shared/.env par le fichier fourni (sauvegarde .bak)
  --dry-run                  Affiche le plan sans modifier le serveur
  -h, --help                 Affiche cette aide
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --deploy-user) DEPLOY_USER="${2:-}"; shift 2 ;;
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --app-dir) APP_DIR="${2:-}"; shift 2 ;;
    --admin-email) ADMIN_EMAIL="${2:-}"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD="${2:-}"; shift 2 ;;
    --keep-releases) KEEP_RELEASES="${2:-}"; shift 2 ;;
    --backup-retention) BACKUP_RETENTION_DAYS="${2:-}"; shift 2 ;;
    --skip-nginx) SKIP_NGINX=1; shift ;;
    --tls-email) TLS_EMAIL="${2:-}"; shift 2 ;;
    --install-docker) INSTALL_DOCKER=1; shift ;;
    --env-file) ENV_SOURCE="${2:-}"; shift 2 ;;
    --deploy-pubkey) DEPLOY_PUBKEY="${2:-}"; shift 2 ;;
    --reset-env) RESET_ENV=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Argument inconnu : $1" ;;
  esac
done

[[ -n "${DOMAIN}" ]] || { usage >&2; die "--domain est obligatoire."; }
[[ "${DEPLOY_USER}" =~ ^[a-z_][a-z0-9_-]*$ ]] || die "Nom de compte invalide : ${DEPLOY_USER}"
[[ "${DEPLOY_USER}" != "root" ]] || die "Le compte de déploiement ne doit pas être root."
[[ "${DOMAIN}" =~ ^[A-Za-z0-9.-]+$ ]] || die "Domaine invalide : ${DOMAIN}"
[[ "${KEEP_RELEASES}" =~ ^[0-9]+$ ]] || die "--keep-releases doit être un entier."
[[ "${BACKUP_RETENTION_DAYS}" =~ ^[0-9]+$ ]] || die "--backup-retention doit être un entier."
[[ -f "${SCRIPT_DIR}/san-wa-deploy" ]] || die "Fichier manquant : ${SCRIPT_DIR}/san-wa-deploy"
[[ -f "${SCRIPT_DIR}/san-wa.service" ]] || die "Fichier manquant : ${SCRIPT_DIR}/san-wa.service"
[[ -f "${SCRIPT_DIR}/san-wa-backup.cron" ]] || die "Fichier manquant : ${SCRIPT_DIR}/san-wa-backup.cron"
[[ -f "${SCRIPT_DIR}/nginx-site.conf.template" ]] || die "Fichier manquant : ${SCRIPT_DIR}/nginx-site.conf.template"
EMAIL_REGEX='^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'
[[ -n "${ADMIN_EMAIL}" ]] || ADMIN_EMAIL="admin@${DOMAIN}"
[[ "${ADMIN_EMAIL}" =~ ${EMAIL_REGEX} ]] || die "Adresse e-mail admin invalide : ${ADMIN_EMAIL}"
if [[ -n "${TLS_EMAIL}" && ! "${TLS_EMAIL}" =~ ${EMAIL_REGEX} ]]; then
  die "Adresse e-mail TLS invalide : ${TLS_EMAIL}"
fi
if [[ -n "${ADMIN_PASSWORD}" ]]; then
  [[ "${ADMIN_PASSWORD}" =~ ^[A-Za-z0-9._@%+=!-]+$ ]] || die "--admin-password ne doit contenir que des caractères alphanumériques ou ._@%+=!-"
  (( ${#ADMIN_PASSWORD} >= 12 )) || die "--admin-password doit contenir au moins 12 caractères."
fi

DEPLOY_HOME="$(getent passwd "${DEPLOY_USER}" 2>/dev/null | cut -d: -f6 || true)"
DEPLOY_HOME="${DEPLOY_HOME:-/home/${DEPLOY_USER}}"

detect_app_dir() {
  local home="$1"
  local candidates=()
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
    printf '[bootstrap-vps] ERREUR: plusieurs répertoires applicatifs détectés :\n' >&2
    printf '  %s\n' "${candidates[@]}" >&2
    printf '[bootstrap-vps] Relancez avec --app-dir <chemin> pour choisir.\n' >&2
    return 1
  fi
  printf '%s\n' "${home}"
}

if [[ -z "${APP_DIR}" ]]; then
  APP_DIR="$(detect_app_dir "${DEPLOY_HOME}")" || exit 1
  log "Répertoire applicatif détecté : ${APP_DIR}"
fi
while [[ "${APP_DIR}" == */ && "${APP_DIR}" != "/" ]]; do
  APP_DIR="${APP_DIR%/}"
done
[[ "${APP_DIR}" = /* ]] || die "--app-dir doit être un chemin absolu."
[[ "${APP_DIR}" != "/" ]] || die "--app-dir ne peut pas être /."
[[ "${APP_DIR}" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "--app-dir contient des caractères non supportés."
case "/${APP_DIR}/" in
  */../*|*/./*) die "--app-dir ne doit contenir ni '..' ni '.'." ;;
esac
case "${APP_DIR}" in
  /home|/root|/etc|/usr|/var|/tmp) die "--app-dir refuse un répertoire système critique : ${APP_DIR}" ;;
esac

if [[ ( ! -f "${APP_DIR}/shared/.env" || "${RESET_ENV}" -eq 1 ) && ! -f "${ENV_SOURCE}" ]]; then
  [[ -f "${ENV_TEMPLATE}" ]] || die "Aucun secret existant dans ${APP_DIR}/shared/.env, fichier source absent (${ENV_SOURCE}) et modèle introuvable (${ENV_TEMPLATE}). Passez --env-file <chemin> ou exécutez depuis le dépôt complet."
  AUTO_GENERATED_ENV=1
fi

if [[ "${DRY_RUN}" -eq 1 ]]; then
  if [[ "${AUTO_GENERATED_ENV}" -eq 1 ]]; then
    if command -v openssl >/dev/null 2>&1; then
      secrets_src_desc="${ENV_TEMPLATE} (généré automatiquement depuis .env.production.example)"
    else
      secrets_src_desc="${ENV_TEMPLATE} (généré automatiquement depuis .env.production.example ; openssl sera installé à l'exécution)"
    fi
  else
    secrets_src_desc="${ENV_SOURCE}$([[ -f "${ENV_SOURCE}" ]] && echo "" || echo " (absent)")"
  fi
  cat <<EOF
[bootstrap-vps] DRY RUN — aucune modification appliquée.
  Compte deploy      : ${DEPLOY_USER}
  Domaine            : ${DOMAIN}
  APP_DIR            : ${APP_DIR}
  Admin e-mail       : ${ADMIN_EMAIL}
  Releases conservées: ${KEEP_RELEASES}
  Rétention backups  : ${BACKUP_RETENTION_DAYS} jours
  Secrets source     : ${secrets_src_desc}
  Secrets existants  : $([[ -f "${APP_DIR}/shared/.env" ]] && echo "conservés" || echo "à créer")
  Reset secrets      : $([[ "${RESET_ENV}" -eq 1 ]] && echo "oui (sauvegarde .bak)" || echo "non")
  Clé publique       : ${DEPLOY_PUBKEY}
  Nginx              : $([[ "${SKIP_NGINX}" -eq 1 ]] && echo "ignoré" || echo "configuré")
  Certbot            : $([[ -n "${TLS_EMAIL}" && "${SKIP_NGINX}" -eq 0 ]] && echo "${TLS_EMAIL}" || echo "non")
  Docker             : $([[ "${INSTALL_DOCKER}" -eq 1 ]] && echo "installation si absent" || echo "doit déjà être présent")
EOF
  exit 0
fi

[[ "${EUID}" -eq 0 ]] || die "Ce script doit être exécuté en root (ou via sudo)."
command -v apt-get >/dev/null 2>&1 || die "Distribution non supportée : apt-get est requis (Ubuntu/Debian)."

install_packages() {
  log "Installation de paquets : $*"
  DEBIAN_FRONTEND=noninteractive apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$@"
}

for required in curl sudo openssl tar; do
  if ! command -v "${required}" >/dev/null 2>&1; then
    install_packages "${required}"
  fi
done
if [[ ! -d /etc/ssl/certs ]]; then
  install_packages ca-certificates
fi

if ! command -v docker >/dev/null 2>&1; then
  if [[ "${INSTALL_DOCKER}" -eq 1 ]]; then
    log "Installation de Docker Engine (script officiel get.docker.com)..."
    curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
    sh /tmp/get-docker.sh
    rm -f /tmp/get-docker.sh
  else
    die "Docker est absent. Relancez avec --install-docker ou installez Docker Engine + Compose v2 manuellement."
  fi
fi
if ! docker compose version >/dev/null 2>&1; then
  install_packages docker-compose-plugin || true
fi
docker compose version >/dev/null 2>&1 || die "Le plugin 'docker compose' reste indisponible."
if command -v systemctl >/dev/null 2>&1; then
  systemctl enable --now docker >/dev/null 2>&1 || warn "Impossible d'activer docker.service (vérifiez manuellement)."
fi

if ! id -u "${DEPLOY_USER}" >/dev/null 2>&1; then
  log "Création du compte de déploiement ${DEPLOY_USER}..."
  useradd --create-home --shell /bin/bash "${DEPLOY_USER}"
fi
DEPLOY_GROUP="$(id -gn "${DEPLOY_USER}")"
DEPLOY_HOME="$(getent passwd "${DEPLOY_USER}" | cut -d: -f6)"
[[ -n "${DEPLOY_HOME}" ]] || die "Impossible de déterminer le home de ${DEPLOY_USER}."

log "Arborescence applicative : ${APP_DIR}"
APP_DIR_EXISTED=0
[[ -d "${APP_DIR}" ]] && APP_DIR_EXISTED=1
mkdir -p "${APP_DIR}"
if [[ "${APP_DIR_EXISTED}" -eq 0 ]]; then
  chown "${DEPLOY_USER}:${DEPLOY_GROUP}" "${APP_DIR}"
  chmod 750 "${APP_DIR}"
fi
install -d -m 0750 -o "${DEPLOY_USER}" -g "${DEPLOY_GROUP}" "${APP_DIR}/releases"
install -d -m 0700 -o "${DEPLOY_USER}" -g "${DEPLOY_GROUP}" \
  "${APP_DIR}/shared" "${APP_DIR}/backups" "${APP_DIR}/backups/postgres"
chown "${DEPLOY_USER}:${DEPLOY_GROUP}" \
  "${APP_DIR}/releases" "${APP_DIR}/shared" "${APP_DIR}/backups" "${APP_DIR}/backups/postgres"
chmod 750 "${APP_DIR}/releases"
chmod 700 "${APP_DIR}/shared" "${APP_DIR}/backups" "${APP_DIR}/backups/postgres"
if [[ -L "${APP_DIR}/current" ]]; then
  chown -h "${DEPLOY_USER}:${DEPLOY_GROUP}" "${APP_DIR}/current"
fi

if [[ -f "${DEPLOY_PUBKEY}" ]]; then
  log "Installation de la clé SSH publique pour ${DEPLOY_USER}..."
  install -d -m 0700 -o "${DEPLOY_USER}" -g "${DEPLOY_GROUP}" "${DEPLOY_HOME}/.ssh"
  touch "${DEPLOY_HOME}/.ssh/authorized_keys"
  chown "${DEPLOY_USER}:${DEPLOY_GROUP}" "${DEPLOY_HOME}/.ssh/authorized_keys"
  chmod 600 "${DEPLOY_HOME}/.ssh/authorized_keys"
  deploy_key="$(head -n 1 "${DEPLOY_PUBKEY}")"
  if ! grep -qxF "${deploy_key}" "${DEPLOY_HOME}/.ssh/authorized_keys"; then
    printf '%s\n' "${deploy_key}" >> "${DEPLOY_HOME}/.ssh/authorized_keys"
  fi
else
  warn "Aucune clé publique fournie (${DEPLOY_PUBKEY}) : la CI ne pourra pas se connecter."
fi

if [[ -f "${APP_DIR}/shared/.env" && "${RESET_ENV}" -eq 0 ]]; then
  log "Secrets existants conservés : ${APP_DIR}/shared/.env"
  chown "${DEPLOY_USER}:${DEPLOY_GROUP}" "${APP_DIR}/shared/.env"
  chmod 600 "${APP_DIR}/shared/.env"
else
  if [[ "${AUTO_GENERATED_ENV}" -eq 1 ]]; then
    log "Génération automatique des secrets de production depuis .env.production.example..."
    if [[ -z "${ADMIN_PASSWORD}" ]]; then
      ADMIN_PASSWORD="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | cut -c1-24)"
    fi
    POSTGRES_PASSWORD="$(openssl rand -hex 24)"
    WAHA_API_KEY="$(openssl rand -hex 24)"
    WAHA_WEBHOOK_SECRET="$(openssl rand -hex 32)"
    ENCRYPTION_KEY="$(openssl rand -hex 32)"
    GENERATED_ENV_TMP="$(mktemp "${TMPDIR:-/tmp}/san-wa-env.XXXXXX")"
    sed \
      -e "s|__POSTGRES_PASSWORD__|${POSTGRES_PASSWORD}|g" \
      -e "s|__WAHA_API_KEY__|${WAHA_API_KEY}|g" \
      -e "s|__WAHA_WEBHOOK_SECRET__|${WAHA_WEBHOOK_SECRET}|g" \
      -e "s|__ENCRYPTION_KEY__|${ENCRYPTION_KEY}|g" \
      -e "s|__DOMAIN__|${DOMAIN}|g" \
      -e "s|__ADMIN_EMAIL__|${ADMIN_EMAIL}|g" \
      -e "s|__ADMIN_PASSWORD__|${ADMIN_PASSWORD}|g" \
      "${ENV_TEMPLATE}" > "${GENERATED_ENV_TMP}"
    chmod 600 "${GENERATED_ENV_TMP}"
    ENV_SOURCE="${GENERATED_ENV_TMP}"
    GENERATED_ADMIN_PASSWORD="${ADMIN_PASSWORD}"
  fi
  if [[ -f "${APP_DIR}/shared/.env" ]]; then
    env_backup="${APP_DIR}/shared/.env.bak.$(date -u +%Y%m%d_%H%M%S)"
    cp -a "${APP_DIR}/shared/.env" "${env_backup}"
    chmod 600 "${env_backup}"
    log "Ancien fichier de secrets sauvegardé : ${env_backup}"
  fi
  log "Installation des secrets de production : ${APP_DIR}/shared/.env"
  install -m 0600 -o "${DEPLOY_USER}" -g "${DEPLOY_GROUP}" "${ENV_SOURCE}" "${APP_DIR}/shared/.env"
fi
if grep -qE '__[A-Z_]+__' "${APP_DIR}/shared/.env"; then
  die "Le fichier ${APP_DIR}/shared/.env contient encore des placeholders. Rendez-le avec provision-vps.sh."
fi
for required_key in NODE_ENV DATABASE_URL REDIS_URL WAHA_API_KEY WAHA_WEBHOOK_SECRET ENCRYPTION_KEY DASHBOARD_URL API_PUBLIC_URL NEXT_PUBLIC_API_URL POSTGRES_USER POSTGRES_PASSWORD POSTGRES_DB ADMIN_SEED_EMAIL ADMIN_SEED_PASSWORD; do
  if ! grep -qE "^${required_key}=" "${APP_DIR}/shared/.env"; then
    warn "Variable absente de shared/.env : ${required_key}"
  fi
done

log "Installation du wrapper, de la configuration et du service systemd..."
install -d -m 0750 /etc/san-wa
install -o root -g root -m 0750 "${SCRIPT_DIR}/san-wa-deploy" /usr/local/sbin/san-wa-deploy
cat > /etc/san-wa/gateway.conf.tmp <<EOF
SAN_WA_APP_DIR="${APP_DIR}"
SAN_WA_DEPLOY_USER="${DEPLOY_USER}"
SAN_WA_DOMAIN="${DOMAIN}"
SAN_WA_PROJECT_NAME="san-whatsapp-gateway"
SAN_WA_KEEP_RELEASES="${KEEP_RELEASES}"
SAN_WA_BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS}"
SAN_WA_HEALTH_TIMEOUT_SECONDS="180"
SAN_WA_PROXY_PORT="3000"
EOF
install -o root -g root -m 0640 /etc/san-wa/gateway.conf.tmp /etc/san-wa/gateway.conf
rm -f /etc/san-wa/gateway.conf.tmp

install -o root -g root -m 0644 "${SCRIPT_DIR}/san-wa.service" /etc/systemd/system/san-wa.service
install -o root -g root -m 0644 "${SCRIPT_DIR}/san-wa-backup.cron" /etc/cron.d/san-wa-backup
touch /var/log/san-wa-backup.log
chmod 600 /var/log/san-wa-backup.log
if command -v systemctl >/dev/null 2>&1; then
  systemctl daemon-reload
  systemctl enable san-wa.service >/dev/null
fi

log "Restriction sudoers (wrapper uniquement)..."
cat > /etc/sudoers.d/san-wa <<EOF
Defaults:${DEPLOY_USER} !requiretty
${DEPLOY_USER} ALL=(root) NOPASSWD: /usr/local/sbin/san-wa-deploy *
EOF
chmod 0440 /etc/sudoers.d/san-wa
visudo -cf /etc/sudoers.d/san-wa >/dev/null

if [[ "${SKIP_NGINX}" -eq 0 ]]; then
  if ! command -v nginx >/dev/null 2>&1; then
    install_packages nginx
  fi
  log "Configuration du vhost Nginx pour ${DOMAIN}..."
  rendered_vhost="/tmp/san-wa-nginx-${DOMAIN}.conf"
  sed "s/__DOMAIN__/${DOMAIN}/g" "${SCRIPT_DIR}/nginx-site.conf.template" > "${rendered_vhost}"
  nginx_target=""
  nginx_enabled=""
  nginx_backup=""
  if [[ -d /etc/nginx/sites-available && -d /etc/nginx/sites-enabled ]]; then
    nginx_target="/etc/nginx/sites-available/${DOMAIN}.conf"
    nginx_enabled="/etc/nginx/sites-enabled/${DOMAIN}.conf"
  else
    nginx_target="/etc/nginx/conf.d/${DOMAIN}.conf"
  fi
  nginx_tls_present=0
  if [[ -f "${nginx_target}" ]] && grep -qE 'ssl_certificate|listen[[:space:]]+443' "${nginx_target}"; then
    nginx_tls_present=1
  fi
  if [[ "${nginx_tls_present}" -eq 1 && -z "${TLS_EMAIL}" ]]; then
    TLS_ACTIVE=1
    log "Vhost TLS existant conservé : ${nginx_target}"
    log "Pour le régénérer, relancez avec --tls-email <email>."
    rm -f "${rendered_vhost}"
  else
    if [[ -f "${nginx_target}" ]]; then
      mkdir -p -m 0700 /root/nginx-backups
      nginx_backup="/root/nginx-backups/$(basename "${nginx_target}").$(date -u +%Y%m%d_%H%M%S)"
      cp -a "${nginx_target}" "${nginx_backup}"
      log "Vhost existant sauvegardé : ${nginx_backup}"
    fi
    install -o root -g root -m 0644 "${rendered_vhost}" "${nginx_target}"
    if [[ -n "${nginx_enabled}" ]]; then
      ln -sfn "${nginx_target}" "${nginx_enabled}"
    fi
    rm -f "${rendered_vhost}"
    if ! nginx -t; then
      warn "Configuration Nginx invalide : restauration du vhost précédent..."
      if [[ -n "${nginx_backup}" ]]; then
        install -o root -g root -m 0644 "${nginx_backup}" "${nginx_target}"
      else
        rm -f "${nginx_target}"
        [[ -n "${nginx_enabled}" ]] && rm -f "${nginx_enabled}"
      fi
      nginx -t || true
      die "Configuration Nginx refusée. Corrigez ${nginx_target} puis relancez le provisionnement."
    fi
    if command -v systemctl >/dev/null 2>&1; then
      systemctl reload nginx 2>/dev/null || systemctl restart nginx
    fi

    if [[ -n "${TLS_EMAIL}" ]]; then
      if ! command -v certbot >/dev/null 2>&1; then
        install_packages certbot python3-certbot-nginx
      fi
      log "Émission du certificat Let's Encrypt pour ${DOMAIN}..."
      if ! certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos --email "${TLS_EMAIL}" --redirect; then
        TLS_FAILED=1
        warn "Émission TLS échouée."
        if [[ -n "${nginx_backup}" ]]; then
          install -o root -g root -m 0644 "${nginx_backup}" "${nginx_target}"
          nginx -t >/dev/null 2>&1 || true
          if command -v systemctl >/dev/null 2>&1; then
            systemctl reload nginx 2>/dev/null || true
          fi
          warn "Ancien vhost restauré : ${nginx_backup}"
        fi
        warn "Vérifiez le DNS puis relancez : certbot --nginx -d ${DOMAIN} --redirect"
      else
        TLS_ACTIVE=1
      fi
    else
      warn "TLS non configuré. Exécutez certbot --nginx -d ${DOMAIN} (ou utilisez --tls-email)."
    fi
  fi
else
  log "Nginx ignoré (--skip-nginx) : configurez un reverse proxy vers http://127.0.0.1:3000 dans votre panneau."
  warn "Vérifiez que les ports 80/443 sont routés vers votre reverse proxy et que TLS est actif."
fi

if [[ -L "${APP_DIR}/current" ]] && command -v systemctl >/dev/null 2>&1; then
  log "Redémarrage de la stack existante via systemd..."
  systemctl restart san-wa.service
fi

cat <<EOF

[bootstrap-vps] Provisionnement terminé.
  APP_DIR          : ${APP_DIR}
  Secrets          : ${APP_DIR}/shared/.env (chmod 600)
  Wrapper          : /usr/local/sbin/san-wa-deploy
  Configuration    : /etc/san-wa/gateway.conf
  Service systemd  : san-wa.service (activé au démarrage)
  Backups          : /etc/cron.d/san-wa-backup (03:15 UTC) -> ${APP_DIR}/backups/postgres
  Journal backups  : /var/log/san-wa-backup.log
  TLS              : $([[ "${TLS_FAILED}" -eq 1 ]] && echo "ÉCHEC — corrigez le DNS puis relancez Certbot" || { [[ "${TLS_ACTIVE}" -eq 1 ]] && echo "actif" || echo "à configurer (certbot)"; })

Prochaines étapes :
  1. Vérifiez les secrets : sudo grep -E '^(DATABASE_URL|DASHBOARD_URL|ADMIN_SEED_EMAIL)=' ${APP_DIR}/shared/.env
  2. Configurez les secrets GitHub : ./infra/scripts/setup-gh-secrets.sh --host <vps> --user ${DEPLOY_USER} --domain ${DOMAIN}
  3. Déployez : git push origin main (ou ./infra/scripts/deploy-vps.sh deploy)
  4. Créez l'admin : ssh ${DEPLOY_USER}@<vps> "sudo /usr/local/sbin/san-wa-deploy seed"
  5. Diagnostiquez : ssh ${DEPLOY_USER}@<vps> "sudo /usr/local/sbin/san-wa-deploy doctor"
EOF

if [[ -n "${GENERATED_ADMIN_PASSWORD}" ]]; then
  cat <<EOF

[bootstrap-vps] Identifiants admin initiaux (à conserver dans votre gestionnaire de mots de passe) :
  E-mail       : ${ADMIN_EMAIL}
  Mot de passe : ${GENERATED_ADMIN_PASSWORD}
  Ces valeurs sont également dans ${APP_DIR}/shared/.env (chmod 600).
EOF
fi
