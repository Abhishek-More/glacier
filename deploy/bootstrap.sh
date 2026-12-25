#!/bin/sh
# Runs to completion before the Glacier services start, on every `docker compose up`. Safe to repeat.
set -eu

chown -R node:node "$UPLOAD_DIRECTORY"
DATABASE_URL_UNPOOLED=$DATABASE_URL node src/migrate.ts
echo 'Glacier is ready'
