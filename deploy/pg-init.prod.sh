#!/bin/sh
# Same roles and databases as pg-init.sql, with passwords from the container's
# environment. Runs once, when the data volume is first created.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v owner_pw="$OWNER_DB_PASSWORD" -v app_pw="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE to_owner LOGIN PASSWORD :'owner_pw';
CREATE ROLE to_app LOGIN PASSWORD :'app_pw';
CREATE DATABASE tickets OWNER to_owner;
SQL
