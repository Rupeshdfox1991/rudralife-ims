# ============================================================================
# Web — Vite production build served by a tiny nginx. Front-facing nginx in
# docker-compose then reverse-proxies to this on the internal network.
# ============================================================================

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
COPY apps/web/package.json ./apps/web/
COPY apps/api/package.json ./apps/api/
COPY packages/shared/package.json ./packages/shared/

RUN npm ci --include-workspace-root --workspaces

COPY apps/web ./apps/web
COPY packages/shared ./packages/shared

RUN npm --workspace @rudralife/web run build

# ---- runtime --------------------------------------------------------------
FROM nginx:1.27-alpine AS runtime
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
