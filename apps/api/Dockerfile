# ============================================================================
# Multi-stage build: compile TS in the builder, run lean dist in production.
# Hoisted node_modules courtesy of npm workspaces means we install once at root.
# ============================================================================

FROM node:22-alpine AS builder
WORKDIR /app

# Copy lock + workspace package files; npm install resolves the entire tree.
COPY package.json package-lock.json* ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/shared/package.json ./packages/shared/

RUN npm ci --include-workspace-root --workspaces

# Copy source for the API + shared package only — web stays out of the api image.
COPY apps/api ./apps/api
COPY packages/shared ./packages/shared

RUN npm --workspace @rudralife/api run build

# ---- runtime --------------------------------------------------------------
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/package.json ./package.json

EXPOSE 4000

# Run via the workspace start script so node ESM resolution picks up the
# linked @rudralife/shared package.
WORKDIR /app/apps/api
CMD ["node", "dist/index.js"]
