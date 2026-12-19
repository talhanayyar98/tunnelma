# Build context: the repository root (see docker-compose.yml).

FROM node:24-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
# Manifests first, so the install layer is reused until dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/tasks/package.json packages/tasks/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @tunnelma/web...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/tasks packages/tasks
COPY apps/web apps/web
# The /api rewrite target and the page headers are fixed when the app is built. EMBED_ORIGINS:
# course platforms that may show participant pages in a frame (docs/integrations.md); none if empty.
ARG API_INTERNAL_URL=http://api:4000
ARG EMBED_ORIGINS=
ENV API_INTERNAL_URL=$API_INTERNAL_URL EMBED_ORIGINS=$EMBED_ORIGINS NEXT_OUTPUT=standalone
RUN pnpm --filter @tunnelma/web build

# The standalone output holds the server and only the dependencies it uses.
FROM node:24-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
# public/ holds the Pyodide runtime and the face engine that the build put there.
COPY --from=build /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
