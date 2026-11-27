# Multi-stage production Dockerfile for a single-client CRNWeb CRM instance
# Target footprint: ~120-200 MB RAM, non-root user, persistent /app/apps/crm/data volume

FROM node:22-alpine AS base
RUN apk add --no-cache libc6-compat

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
COPY apps/crm/package.json ./apps/crm/
COPY packages/sdk/package.json ./packages/sdk/
RUN npm ci

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm --workspace=packages/sdk run build && npm --workspace=apps/crm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

COPY --from=builder /app/apps/crm/.next/standalone ./
COPY --from=builder /app/apps/crm/.next/static ./apps/crm/.next/static
COPY --from=builder /app/apps/crm/public ./apps/crm/public

RUN mkdir -p /app/apps/crm/data/media && chown -R nextjs:nodejs /app/apps/crm/data

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "apps/crm/server.js"]
