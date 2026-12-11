#!/usr/bin/env bash
set -euo pipefail

resolve_pg_bin() {
  if [ -n "${PG_BIN:-}" ] && [ -x "${PG_BIN}/initdb" ] && [ -x "${PG_BIN}/pg_ctl" ]; then
    printf '%s\n' "${PG_BIN}"
    return 0
  fi
  if command -v initdb >/dev/null 2>&1 && command -v pg_ctl >/dev/null 2>&1; then
    dirname "$(command -v pg_ctl)"
    return 0
  fi
  local candidate
  while IFS= read -r candidate; do
    if [ -x "${candidate}/initdb" ] && [ -x "${candidate}/pg_ctl" ]; then
      printf '%s\n' "${candidate}"
      return 0
    fi
  done < <(find /usr/lib/postgresql -mindepth 2 -maxdepth 2 -type d -name bin 2>/dev/null | sort -Vr)
  echo "[local-pg] Erreur: binaires PostgreSQL (initdb/pg_ctl) introuvables." >&2
  echo "[local-pg] Démarrez PostgreSQL via Docker : docker compose -f infra/docker-compose.dev.yml up -d" >&2
  echo "[local-pg] Ou définissez PG_BIN=/chemin/vers/postgres/bin." >&2
  exit 1
}

PG_BIN="$(resolve_pg_bin)"
PSQL_BIN="${PG_BIN}/psql"
if [ ! -x "${PSQL_BIN}" ]; then
  PSQL_BIN="$(command -v psql || true)"
fi
[ -n "${PSQL_BIN}" ] || {
  echo "[local-pg] Erreur: psql introuvable." >&2
  exit 1
}

PGDATA="${PGDATA:-/tmp/san_wa_pgdata}"
PGLOG="${PGLOG:-/tmp/san_wa_pg.log}"
PGHOST="127.0.0.1"
PGPORT="${PGPORT:-5433}"
PGUSER="san_wa"
PGPASS="san_wa_dev"

ensure_init() {
  if [ ! -f "$PGDATA/PG_VERSION" ]; then
    echo "[local-pg] Initialisation PostgreSQL local dans $PGDATA..."
    "$PG_BIN/initdb" -D "$PGDATA" -U "$PGUSER" --auth=trust --encoding=UTF8 --locale=C.UTF-8 >/dev/null
  fi
}

ensure_dbs() {
  "$PSQL_BIN" -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d postgres -v ON_ERROR_STOP=1 -c \
    "ALTER USER ${PGUSER} WITH PASSWORD '${PGPASS}';" >/dev/null

  for db in san_whatsapp_api san_whatsapp_api_test; do
    exists=$("$PSQL_BIN" -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='${db}'")
    if [ "$exists" != "1" ]; then
      echo "[local-pg] Création de la base $db..."
      "$PSQL_BIN" -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${db};" >/dev/null
    fi
  done
}

case "${1:-status}" in
  start)
    ensure_init
    if ! "$PG_BIN/pg_ctl" -D "$PGDATA" status >/dev/null 2>&1; then
      echo "[local-pg] Démarrage PostgreSQL sur ${PGHOST}:${PGPORT}..."
      "$PG_BIN/pg_ctl" -D "$PGDATA" -o "-p ${PGPORT} -k /tmp -h ${PGHOST}" -l "$PGLOG" -w start >/dev/null
    else
      echo "[local-pg] Cluster déjà actif sur ${PGHOST}:${PGPORT}."
    fi
    ensure_dbs
    echo "[local-pg] Prêt : postgres://${PGUSER}:${PGPASS}@${PGHOST}:${PGPORT}/san_whatsapp_api"
    ;;
  stop)
    if "$PG_BIN/pg_ctl" -D "$PGDATA" status >/dev/null 2>&1; then
      "$PG_BIN/pg_ctl" -D "$PGDATA" -m fast -w stop >/dev/null
      echo "[local-pg] Arrêté."
    else
      echo "[local-pg] Déjà arrêté."
    fi
    ;;
  status)
    "$PG_BIN/pg_ctl" -D "$PGDATA" status
    ;;
  *)
    echo "Usage: $0 {start|stop|status}" >&2
    exit 2
    ;;
esac
