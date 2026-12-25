FROM node:24-bookworm-slim AS base
# Chrome Headless Shell libraries (remotion.dev/docs/miscellaneous/linux-dependencies), ffmpeg/ffprobe for
# narration, audio splits and QA, and free stand-ins for the macOS fonts Glow Theory names.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libxrandr2 libxkbcommon0 \
    libxfixes3 libxcomposite1 libxdamage1 libpango-1.0-0 libcairo2 libcups2 \
    fontconfig fonts-lato fonts-comic-neue fonts-liberation \
  && rm -rf /var/lib/apt/lists/*
# Strong aliases so Chrome accepts them: Avenir Next -> Lato (has Semibold), Chalkboard -> Comic Neue.
# Helvetica Neue falls through to Arial, which fontconfig maps to Liberation Sans.
RUN printf '%s\n' '<?xml version="1.0"?>' '<!DOCTYPE fontconfig SYSTEM "fonts.dtd">' '<fontconfig>' \
    '<alias binding="strong"><family>Avenir Next</family><prefer><family>Lato</family></prefer></alias>' \
    '<alias binding="strong"><family>Chalkboard SE</family><prefer><family>Comic Neue</family></prefer></alias>' \
    '<alias binding="strong"><family>Chalkboard</family><prefer><family>Comic Neue</family></prefer></alias>' \
    '</fontconfig>' > /etc/fonts/local.conf \
  && fc-cache -f
WORKDIR /glacier
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/pipeline/package.json apps/pipeline/
COPY apps/generator/package.json apps/generator/
COPY apps/distributor/package.json apps/distributor/
COPY packages/accounts/package.json packages/accounts/
COPY packages/storage/package.json packages/storage/
COPY packages/claude/package.json packages/claude/
COPY packages/quality-checks/package.json packages/quality-checks/
COPY packages/scriptwriter/package.json packages/scriptwriter/
COPY packages/voiceover/package.json packages/voiceover/
RUN corepack enable && pnpm install --filter @glacier/pipeline... --prod --frozen-lockfile
WORKDIR /glacier/apps/pipeline
# Remotion resolves its browser from the cwd's node_modules/.remotion, so fetch the matching
# headless shell from the runtime cwd. Only renders and the webpack cache write to disk.
RUN node -e "require('../generator/node_modules/@remotion/renderer').ensureBrowser()" \
  && mkdir -p ../generator/out ../generator/node_modules/.cache \
  && chown node:node ../generator/out ../generator/node_modules/.cache
COPY packages/claude/*.ts /glacier/packages/claude/
COPY packages/quality-checks/*.ts /glacier/packages/quality-checks/
COPY packages/scriptwriter/*.ts /glacier/packages/scriptwriter/
COPY packages/voiceover/*.ts /glacier/packages/voiceover/
COPY packages/accounts/*.ts /glacier/packages/accounts/
COPY packages/storage/*.ts /glacier/packages/storage/
COPY apps/distributor/posts.mjs apps/distributor/index.d.mts /glacier/apps/distributor/
COPY apps/generator/src /glacier/apps/generator/src
COPY apps/generator/remotion /glacier/apps/generator/remotion
COPY apps/generator/scripts /glacier/apps/generator/scripts
COPY apps/generator/public/beauty /glacier/apps/generator/public/beauty
COPY apps/pipeline/*.ts ./
USER node

# Self-hosted (deploy/compose.yaml): the same worker on a loop, plus the CLIs the script studio signs in with.
FROM base AS worker
USER root
# A new volume mounted here takes over this owner.
RUN mkdir /uploads && chown node:node /uploads
RUN npm install -g @anthropic-ai/claude-code@2.1.356 @openai/codex@0.179.0 && npm cache clean --force
COPY apps/pipeline/worker.sh ./
USER node
CMD ["sh", "worker.sh"]

# Railway cron builds the last stage.
FROM base
CMD ["node", "index.ts", "cloud"]
