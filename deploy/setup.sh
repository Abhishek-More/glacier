#!/bin/sh
# Installs or updates Glacier on this machine: ./deploy/setup.sh
# Asks a few questions once, saves them with generated secrets in deploy/.env, then builds and starts everything.
# To change an answer, edit deploy/.env and run this again. Answers can also come from the environment (ADMIN_EMAIL=... etc).
set -eu
cd "$(dirname "$0")"
umask 077

docker compose version >/dev/null 2>&1 || { echo 'Install Docker first: https://docs.docker.com/get-docker/' >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo 'Docker is not running, or this user cannot use it.' >&2; exit 1; }

# ask NAME "question": keeps a value already in the environment; blank when there is no terminal.
ask() {
  eval "answer=\${$1:-}"
  if [ -z "$answer" ] && [ -t 0 ]; then
    printf '%s: ' "$2" >&2
    read -r answer
  fi
  case "$answer" in *\'*) echo "$1 cannot contain a single quote" >&2; exit 1 ;; esac
  eval "$1=\$answer"
}
secret() { openssl rand -hex "${1:-32}"; }

if [ ! -f .env ]; then
  ask ADMIN_EMAIL 'Your Google account email (the only one that can sign in)'
  case "$ADMIN_EMAIL" in *?@?*.?*) ;; *) echo 'ADMIN_EMAIL must be an email address' >&2; exit 1 ;; esac
  ask DOMAIN 'Domain pointing at this machine, e.g. example.com (blank to try it on localhost)'
  echo 'Keys below are optional. Leave any blank and add it to deploy/.env later.' >&2
  ask GOOGLE_CLIENT_ID 'Google OAuth client ID (sign-in and YouTube)'
  ask GOOGLE_CLIENT_SECRET 'Google OAuth client secret'
  ask FACEBOOK_APP_ID 'Meta app ID (Facebook and Instagram)'
  ask FACEBOOK_APP_SECRET 'Meta app secret'
  ask OPENAI_API_KEY 'OpenAI API key (scripts, checks, comment replies and chat)'
  ask ELEVENLABS_API_KEY 'ElevenLabs API key (voice)'
  ask RESEND_API_KEY 'Resend API key (email alerts)'
  if [ -n "$DOMAIN" ]; then
    dashboard="https://glacier.$DOMAIN" profile=https
  else
    dashboard=http://localhost:3000 profile=
  fi
  # Written whole, then moved, so an interrupted run never leaves half a file.
  cat > .env.new <<EOF
ADMIN_EMAIL='$ADMIN_EMAIL'
DASHBOARD_URL='$dashboard'
COMPOSE_PROFILES='$profile'

GOOGLE_CLIENT_ID='$GOOGLE_CLIENT_ID'
GOOGLE_CLIENT_SECRET='$GOOGLE_CLIENT_SECRET'
FACEBOOK_APP_ID='$FACEBOOK_APP_ID'
FACEBOOK_APP_SECRET='$FACEBOOK_APP_SECRET'
OPENAI_API_KEY='$OPENAI_API_KEY'
ELEVENLABS_API_KEY='$ELEVENLABS_API_KEY'
RESEND_API_KEY='$RESEND_API_KEY'
# Sender on a domain verified in Resend. Blank only delivers to your own Resend account's address.
ALERT_FROM=''

# Generated. Keep these: the database and connected accounts depend on them.
POSTGRES_PASSWORD='$(secret)'
AUTH_SECRET='$(secret)'
META_VERIFY_TOKEN='$(secret)'
EOF
  mv .env.new .env
fi

# add NAME "comment": a generated secret, unless .env has one already. Also how older installs get newer secrets.
add() {
  grep -q "^$1=" .env && return
  key=$(secret) # On its own line so a failed openssl stops here instead of saving a blank key.
  # The leading newline keeps this off the last line if the file doesn't end with one.
  printf "\n# %s\n%s='%s'\n" "$2" "$1" "$key" >> .env
}
add TOKEN_KEY 'Encrypts account sign-ins. Losing it means reconnecting every account.'
add CRON_SECRET 'Lets the timer, and nobody else, start the publisher.'
add PUBLISHED_SECRET 'Lets the publisher, and nobody else, tell the comments service about a new post.'

docker compose up -d --build --remove-orphans
docker compose up -d --wait dashboard

# What the move from Postiz could not bring along as it was.
docker compose logs --no-log-prefix bootstrap | grep '^! ' || true

value() { sed -n "s/^$1='\(.*\)'\$/\1/p" .env; }
dashboard=$(value DASHBOARD_URL)
cat <<EOF

Glacier is running.
  Dashboard  $dashboard

Until Google sign-in is set up, the dashboard shows the demo. In your Google OAuth client, allow these redirect URIs:
  $dashboard/auth/callback
  $dashboard/channels/callback/google
In your Meta app:
  $dashboard/channels/callback/meta
  Webhook $dashboard/meta, verify token META_VERIFY_TOKEN in deploy/.env

Then sign in, connect accounts in Channels, and pick channels and times in Automation.
To use Glacier from Claude, ChatGPT or another AI app, press the overlapping logos on the Overview page.
To write scripts from the dashboard, sign the worker in once, from the deploy folder:
  docker compose exec worker claude auth login
  docker compose exec worker codex login --device-auth
EOF
