#!/bin/sh
# Runs to completion before the Glacier services start, on every `docker compose up`. Safe to repeat.
set -eu

# Values go in as psql variables, never into the SQL text.
glacier() { psql "$DATABASE_URL" -qAt -v ON_ERROR_STOP=1 "$@"; }

chown -R node:node "$UPLOAD_DIRECTORY"

fresh=$(glacier -c "select to_regclass('public.schema_migrations') is null")
DATABASE_URL_UNPOOLED=$DATABASE_URL node src/migrate.ts
if [ "$fresh" = t ]; then
  # Brands the API-key worker can run. Nothing publishes until Automation has a channel and a time.
  glacier -c "update niches set cloud_pilot_start = current_date where slug in ('beauty', 'pickleball')"
fi
echo 'Glacier is ready'
