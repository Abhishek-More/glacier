# Build context: repo root. Targets: dashboard, services. The worker is apps/pipeline/glow.Dockerfile.
FROM node:24-alpine AS node
WORKDIR /glacier
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable

FROM node AS build
COPY apps/dashboard/package.json apps/dashboard/
COPY packages/accounts/package.json packages/accounts/
COPY packages/publisher/package.json packages/publisher/
COPY packages/storage/package.json packages/storage/
RUN pnpm install --filter @glacier/dashboard... --frozen-lockfile
COPY packages/accounts/*.ts packages/accounts/
COPY packages/publisher/*.ts packages/publisher/
COPY packages/storage/*.ts packages/storage/
COPY apps/dashboard apps/dashboard
RUN cd apps/dashboard && NEXT_STANDALONE=1 NEXT_TELEMETRY_DISABLED=1 pnpm build

FROM node:24-alpine AS dashboard
WORKDIR /glacier
COPY --from=build /glacier/apps/dashboard/.next/standalone ./
COPY --from=build /glacier/apps/dashboard/.next/static apps/dashboard/.next/static
ENV HOSTNAME=0.0.0.0 PORT=3000
# A new volume mounted here takes over this owner.
RUN mkdir /uploads && chown node:node /uploads
USER node
CMD ["node", "apps/dashboard/server.js"]

# First-run setup, comment replies and the hourly analytics and cost sync.
FROM node AS services
RUN apk add --no-cache postgresql17-client
COPY apps/distributor/package.json apps/distributor/
COPY packages/accounts/package.json packages/accounts/
COPY packages/storage/package.json packages/storage/
RUN pnpm install --filter @glacier/distributor... --prod --frozen-lockfile
COPY packages/accounts/*.ts packages/accounts/
COPY packages/storage/*.ts packages/storage/
COPY apps/distributor apps/distributor
# migrate.ts reads ../db and only needs the postgres package installed above.
COPY apps/generator/src/migrate.ts apps/distributor/src/
COPY apps/generator/db apps/distributor/db
COPY deploy/bootstrap.sh apps/distributor/
WORKDIR /glacier/apps/distributor
USER node
