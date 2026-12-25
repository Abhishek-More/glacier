#!/bin/sh
# Runs to completion before the Glacier services start, on every `docker compose up`. Safe to repeat.
set -eu

# Values go in as psql variables, never into the SQL text.
glacier() { psql "$DATABASE_URL" -qAt -v ON_ERROR_STOP=1 "$@"; }
postiz() { psql "$POSTIZ_DATABASE_URL" -qAt -v ON_ERROR_STOP=1 "$@"; }

fresh=$(glacier -c "select to_regclass('public.schema_migrations') is null")
DATABASE_URL_UNPOOLED=$DATABASE_URL node src/migrate.ts
if [ "$fresh" = t ]; then
  # Brands the API-key worker can run. Nothing publishes until Automation has a channel and a time.
  glacier -c "update niches set cloud_pilot_start = current_date where slug in ('beauty', 'pickleball')"
fi

# Postiz lets the first account register, then closes sign-ups.
if [ "$(postiz -c 'select count(*) from "Organization"')" = 0 ]; then
  node --input-type=module -e '
    const { ADMIN_EMAIL: email, POSTIZ_ADMIN_PASSWORD: password, POSTIZ_URL } = process.env;
    const r = await fetch(`${POSTIZ_URL}/api/auth/register`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider: "LOCAL", company: "Glacier", email, password }) });
    if (!r.ok) throw new Error(`Postiz registration failed (${r.status}): ${(await r.text()).slice(0, 300)}`);
  '
  echo "Registered $ADMIN_EMAIL in Postiz"
fi
org=$(postiz -c 'select id from "Organization" order by "createdAt" limit 1')
[ -n "$org" ] || { echo 'Postiz has no workspace' >&2; exit 1; }
postiz -v org="$org" -v key="$POSTIZ_API_KEY" <<'SQL'
update "Organization" set "apiKey" = :'key' where id = :'org' and "apiKey" is distinct from :'key';
SQL

# Restricted roles: comments and analytics see only account tokens, never Postiz itself.
postiz -v org="$org" -v integrations='*' -f railway/postiz-comments.sql
postiz -v org="$org" -f railway/postiz-youtube.sql
postiz -v password="$READER_PASSWORD" <<'SQL'
alter role glacier_comments password :'password';
alter role glacier_youtube password :'password';
SQL

# Copied before the hourly analytics sync starts, so an upgraded install has accounts for its first run.
# A new install has none yet, which is fine: the comments service copies again every 15 minutes.
POSTIZ_READER_URL="$POSTIZ_DATABASE_URL" node import-accounts.mjs
echo 'Glacier is ready'
