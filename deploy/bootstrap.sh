#!/bin/sh
# Runs to completion before the Glacier services start, on every `docker compose up`. Safe to repeat.
set -eu

# Values go in as psql variables, never into the SQL text.
glacier() { psql "$DATABASE_URL" -qAt -v ON_ERROR_STOP=1 "$@"; }
postiz() { psql "$POSTIZ_DATABASE_URL" -qAt -v ON_ERROR_STOP=1 "$@"; }

chown -R node:node "$UPLOAD_DIRECTORY"

fresh=$(glacier -c "select to_regclass('public.schema_migrations') is null")
DATABASE_URL_UNPOOLED=$DATABASE_URL node src/migrate.ts
if [ "$fresh" = t ]; then
  # Brands the API-key worker can run. Nothing publishes until Automation has a channel and a time.
  glacier -c "update niches set cloud_pilot_start = current_date where slug in ('beauty', 'pickleball')"
fi

# Older installs published through Postiz. Its accounts, posts and files move over once; its data is still there afterwards
# if you need it. Renaming its database first shuts Postiz out, and fails while it is connected.
exists() { [ "$(glacier -c "select count(*) from pg_database where datname = '$1'")" = 1 ]; }
if exists postiz && ! glacier -c 'alter database postiz rename to postiz_moving'; then
  echo 'Postiz is still running, so posts could go out twice. Run ./deploy/setup.sh, which stops it first.' >&2
  exit 1
fi
if exists postiz_moving; then
  org=$(postiz -c "select case when to_regclass('public.\"Organization\"') is not null then 'yes' end")
  [ -z "$org" ] || org=$(postiz -c 'select id from "Organization" order by "createdAt" limit 1')
  if [ -n "$org" ]; then
    postiz -v org="$org" -v integrations='*' -f railway/postiz-comments.sql
    POSTIZ_READER_URL=$POSTIZ_DATABASE_URL node import-posts.mjs --move
  fi
  glacier -c 'alter database postiz_moving rename to postiz_old'
fi
echo 'Glacier is ready'
