#!/usr/bin/env bash
# Starts a throwaway copy of what Supabase runs (Postgres, Auth, REST) for tests on this machine.
# Uses made-up accounts and a made-up secret. Never point it at a real project.
set -euo pipefail
cd "$(dirname "$0")/.."
DIR=/tmp/w3-pg; PG=/usr/lib/postgresql/16/bin; PORT=54322
SECRET=local-test-only-secret-local-test-only
DB="postgres://postgres@127.0.0.1:$PORT/postgres"
docker rm -f w3-auth w3-rest >/dev/null 2>&1 || true
pkill -f dev/router.mjs || true
[ -d $DIR ] && su postgres -c "$PG/pg_ctl -D $DIR/data stop -m immediate" >/dev/null 2>&1 || true
rm -rf $DIR; mkdir -p $DIR; chown postgres $DIR
su postgres -c "$PG/initdb -D $DIR/data -A trust -U postgres >/dev/null && $PG/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log -w start >/dev/null"
psql -q "$DB" <<SQL
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;
create role supabase_auth_admin login createrole; create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
grant usage on schema auth to anon, authenticated, service_role; grant create on database postgres to supabase_auth_admin;
SQL
docker run -d --name w3-auth --network host -e GOTRUE_API_HOST=127.0.0.1 -e PORT=9999 -e GOTRUE_DB_DRIVER=postgres \
  -e DATABASE_URL="postgres://supabase_auth_admin@127.0.0.1:$PORT/postgres" -e API_EXTERNAL_URL=http://127.0.0.1:54321/auth/v1 \
  -e GOTRUE_SITE_URL=http://localhost:3000 -e GOTRUE_JWT_SECRET=$SECRET -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated \
  -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_DISABLE_SIGNUP=false \
  -e GOTRUE_MAILER_AUTOCONFIRM=true -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true supabase/gotrue:v2.183.0 >/dev/null
for _ in $(seq 40); do curl -fs http://127.0.0.1:9999/health >/dev/null && break; sleep .5; done
psql -q -v ON_ERROR_STOP=1 "$DB" -c "grant select on auth.users to postgres" 
for f in supabase/migrations/*.sql; do psql -q -v ON_ERROR_STOP=1 "$DB" -f "$f"; done
docker run -d --name w3-rest --network host -e PGRST_DB_URI="postgres://authenticator@127.0.0.1:$PORT/postgres" -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET=$SECRET -e PGRST_SERVER_PORT=3001 postgrest/postgrest:v14.1 >/dev/null
nohup node dev/router.mjs >/tmp/w3-router.log 2>&1 &
pkill -f dev/fake-claude.mjs || true
nohup node dev/fake-claude.mjs >/tmp/w3-fake-claude.log 2>&1 &
pkill -f dev/fake-mail.mjs || true
nohup node dev/fake-mail.mjs >/tmp/w3-fake-mail.log 2>&1 &
sleep 1
for who in sales sales2 approver admin norole; do
  curl -fs http://127.0.0.1:54321/auth/v1/signup -H 'content-type: application/json' -d "{\"email\":\"$who@test.local\",\"password\":\"local-only-$who\"}" >/dev/null
done
psql -q "$DB" -c "update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('proposal_role',
  case split_part(email,'@',1) when 'sales' then 'salesperson' when 'sales2' then 'salesperson' else split_part(email,'@',1) end)
  where email <> 'norole@test.local'"
echo "Local stack ready on http://127.0.0.1:54321"
