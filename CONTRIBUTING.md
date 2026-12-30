# Contributing

For anything bigger than a small fix, open an issue first so we can agree on it.

## Run the dashboard

You need Node.js 24, [pnpm](https://pnpm.io/installation) 9 and Docker.

1. Start a database:

   ```sh
   docker run -d --name glacier-dev -p 127.0.0.1:5432:5432 -e POSTGRES_USER=glacier -e POSTGRES_PASSWORD=glacier postgres:17-alpine
   ```

2. Write the two settings files that `pnpm dev` reads:

   ```sh
   cat > .env <<EOF
   DATABASE_URL=postgres://glacier:glacier@127.0.0.1:5432/glacier
   DATABASE_URL_UNPOOLED=postgres://glacier:glacier@127.0.0.1:5432/glacier
   TOKEN_KEY=$(openssl rand -hex 32)
   UPLOAD_DIRECTORY=$PWD/uploads
   MEDIA_URL=http://127.0.0.1:3000/media
   EOF
   cp apps/distributor/.env.example apps/distributor/.env
   ```

3. Install, set up the database and start:

   ```sh
   pnpm install
   pnpm migrate
   pnpm --filter @glacier/dashboard dev
   ```

Open `http://127.0.0.1:3000`. You're signed in as the owner of an empty workspace. For the chat, add `OPENAI_API_KEY` to `.env`. [Every other setting](https://docs.glaciersocials.com/self-host/environment-variables) is optional too.

The website is in `apps/landing`: `pnpm --filter @glacier/landing dev`.

## Before you open a pull request

- Run `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:browser`. Pull requests run all four. The tests need Docker, and the browser ones Google Chrome.
- Add a test for what you changed. [AGENTS.md](AGENTS.md#tests) says where.
- Read [AGENTS.md](AGENTS.md). It has the design rules, and what to do when you add a server action or a route. They're for people too.
- For a database change, add a new numbered file in `packages/database/db`. Never edit an old one. Then run `pnpm migrate` and `pnpm --filter @glacier/database schema`.

Found a security problem? See [SECURITY.md](SECURITY.md).

