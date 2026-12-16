# syntax=docker/dockerfile:1.7
#
# War of Captains — multi-stage build.
#   runner : minimal production image (Next.js standalone server, non-root)
#   tools  : full source + dev deps, used for `prisma migrate deploy`, tests and the admin CLI
#
ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
# openssl is needed by the Prisma CLI (migrations) on slim images.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

# ---- dependencies (cached unless the lockfile changes) ----
FROM base AS deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# ---- build ----
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# the game's Season 0 start, baked into the build; empty = the default in game/config/v1.ts
ARG NEXT_PUBLIC_SEASON_START=""
ENV NEXT_PUBLIC_SEASON_START=$NEXT_PUBLIC_SEASON_START
RUN npx prisma generate && npm run build

# ---- tools: migrations, admin CLI, tests ----
FROM builder AS tools
CMD ["npx", "prisma", "migrate", "deploy"]

# ---- production runtime ----
FROM ${NODE_IMAGE} AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Heap capped for a 4 GB / 1 vCPU VPS (Postgres + Caddy share the box). Raise with NODE_MAX_OLD_SPACE.
CMD ["sh", "-c", "exec node --max-old-space-size=${NODE_MAX_OLD_SPACE:-768} server.js"]
