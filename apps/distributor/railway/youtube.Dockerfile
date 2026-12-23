FROM node:24-alpine
WORKDIR /glacier
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/distributor/package.json apps/distributor/
RUN corepack enable && pnpm install --filter @glacier/distributor --prod --frozen-lockfile
WORKDIR /glacier/apps/distributor
COPY apps/distributor/youtube.mjs apps/distributor/google.mjs apps/distributor/video-counters.mjs apps/distributor/facebook.mjs ./
USER node
CMD ["node", "youtube.mjs"]
