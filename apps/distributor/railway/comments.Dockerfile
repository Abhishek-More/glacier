FROM node:24-alpine
WORKDIR /glacier
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/distributor/package.json apps/distributor/
COPY packages/accounts/package.json packages/accounts/
RUN corepack enable && pnpm install --filter @glacier/distributor... --prod --frozen-lockfile
COPY packages/accounts/*.ts packages/accounts/
WORKDIR /glacier/apps/distributor
COPY apps/distributor/postiz.mjs apps/distributor/import-accounts.mjs ./
COPY apps/distributor/comments ./comments
USER node
CMD ["node", "comments/server.mjs"]
