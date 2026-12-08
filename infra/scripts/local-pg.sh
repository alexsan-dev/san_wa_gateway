#!/usr/bin/env bash
set -euo pipefail

PG_BIN="/usr/lib/postgresql/18/bin"
PGDATA="/tmp/san_wa_pgdata"
PGLOG="/tmp/san_wa_pg.log"
PGHOST="127.0.0.1"
PGPORT="5433"
PGUSER="san_wa"
PGPASS="san_wa_dev"

ensure_init() {
  if [ ! -f "$PGDATA/PG_VERSION" ]; then
    echo "[local-pg] Initialisation PostgreSQL 18 dans $PGDATA..."
    "$PG_BIN/initdb" -D "$PGDATA" -U "$PGUSER" --auth=trust --encoding=UTF8 --locale=C.UTF-8 >/dev/null
  fi
}

ensure_dbs() {
  psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d postgres -v ON_ERROR_STOP=1 -c \
    "ALTER USER ${PGUSER} WITH PASSWORD '${PGPASS}';" >/dev/null

  for db in san_whatsapp_api san_whatsapp_api_test; do
    exists=$(psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='${db}'")
    if [ "$exists" != "1" ]; then
      echo "[local-pg] Création de la base $db..."
      psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE ${db};" >/dev/null
    fi
  done
}

case "${1:-status}" in
  start)
    ensure_init
    if ! "$PG_BIN/pg_ctl" -D "$PGDATA" status >/dev/null 2>&1; then
      echo "[local-pg] Démarrage PostgreSQL 18 sur ${PGHOST}:${PGPORT}..."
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
