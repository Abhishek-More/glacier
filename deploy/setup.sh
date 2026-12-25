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
  ask INSTAGRAM_APP_ID 'Instagram app ID (only for Instagram accounts without a Facebook Page)'
  ask INSTAGRAM_APP_SECRET 'Instagram app secret'
  ask OPENAI_API_KEY 'OpenAI API key (scripts, checks, comment replies and chat)'
  ask ELEVENLABS_API_KEY 'ElevenLabs API key (voice)'
  ask RESEND_API_KEY 'Resend API key (email alerts)'
  if [ -n "$DOMAIN" ]; then
    dashboard="https://glacier.$DOMAIN" postiz="https://postiz.$DOMAIN" profile=https insecure=
  else
    dashboard=http://localhost:3000 postiz=http://localhost:4007 profile= insecure=true
  fi
  # Written whole, then moved, so an interrupted run never leaves half a file.
  cat > .env.new <<EOF
ADMIN_EMAIL='$ADMIN_EMAIL'
DASHBOARD_URL='$dashboard'
POSTIZ_PUBLIC_URL='$postiz'
COMPOSE_PROFILES='$profile'
POSTIZ_NOT_SECURED='$insecure'

GOOGLE_CLIENT_ID='$GOOGLE_CLIENT_ID'
GOOGLE_CLIENT_SECRET='$GOOGLE_CLIENT_SECRET'
FACEBOOK_APP_ID='$FACEBOOK_APP_ID'
FACEBOOK_APP_SECRET='$FACEBOOK_APP_SECRET'
INSTAGRAM_APP_ID='$INSTAGRAM_APP_ID'
INSTAGRAM_APP_SECRET='$INSTAGRAM_APP_SECRET'
OPENAI_API_KEY='$OPENAI_API_KEY'
ELEVENLABS_API_KEY='$ELEVENLABS_API_KEY'
RESEND_API_KEY='$RESEND_API_KEY'
# Sender on a domain verified in Resend. Blank only delivers to your own Resend account's address.
ALERT_FROM=''

# Generated. Keep these: the database and connected accounts depend on them.
POSTIZ_ADMIN_PASSWORD='$(secret 12)'
POSTGRES_PASSWORD='$(secret)'
READER_PASSWORD='$(secret)'
JWT_SECRET='$(secret)'
AUTH_SECRET='$(secret)'
POSTIZ_API_KEY='$(secret)'
POSTIZ_WEBHOOK_SECRET='$(secret)'
META_VERIFY_TOKEN='$(secret)'
# Encrypts account sign-ins. Losing it means reconnecting every account.
TOKEN_KEY='$(secret)'
# Lets the timer, and nobody else, start the publisher.
CRON_SECRET='$(secret)'
EOF
  mv .env.new .env
fi

# Installs from before accounts were stored in Glacier have no TOKEN_KEY. An existing one is never touched.
if ! grep -q '^TOKEN_KEY=' .env; then
  key=$(secret) # On its own line so a failed openssl stops here instead of saving a blank key.
  # The leading newline keeps this off the last line if the file doesn't end with one.
  printf "\n# Encrypts account sign-ins. Losing it means reconnecting every account.\nTOKEN_KEY='%s'\n" "$key" >> .env
fi
if ! grep -q '^CRON_SECRET=' .env; then
  key=$(secret)
  printf "\n# Lets the timer, and nobody else, start the publisher.\nCRON_SECRET='%s'\n" "$key" >> .env
fi

docker compose up -d --build --remove-orphans
docker compose up -d --wait dashboard

value() { sed -n "s/^$1='\(.*\)'\$/\1/p" .env; }
dashboard=$(value DASHBOARD_URL)
postiz=$(value POSTIZ_PUBLIC_URL)
# Instagram only returns to HTTPS, so Postiz sends localhost through this redirect.
case "$postiz" in https:*) instagram=$postiz ;; *) instagram="https://redirectmeto.com/$postiz" ;; esac
cat <<EOF

Glacier is running.
  Dashboard  $dashboard
  Postiz     $postiz  (sign in as $(value ADMIN_EMAIL), password POSTIZ_ADMIN_PASSWORD in deploy/.env)

Until Google sign-in is set up, the dashboard shows the demo. In your Google OAuth client, allow these redirect URIs:
  $dashboard/auth/callback
  $postiz/integrations/social/youtube
In your Meta app:
  $postiz/integrations/social/facebook
  $postiz/integrations/social/instagram
  $instagram/integrations/social/instagram-standalone  (only to sign in directly with Instagram)
  Webhook $dashboard/meta, verify token META_VERIFY_TOKEN in deploy/.env

Then sign in, connect accounts in Channels, and pick channels and times in Automation.
To use Glacier from Claude, ChatGPT or another AI app, press the overlapping logos on the Overview page.
To write scripts from the dashboard, sign the worker in once, from the deploy folder:
  docker compose exec worker claude auth login
  docker compose exec worker codex login --device-auth
EOF
