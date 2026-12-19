# Build context: the repository root (see docker-compose.yml).

FROM node:24-slim AS build
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo
# Manifests first, so the install layer is reused until dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/tasks/package.json packages/tasks/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @tunnelma/api...
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/tasks packages/tasks
COPY apps/api apps/api
RUN pnpm --filter @tunnelma/api build

# The bundle has every dependency inlined, so the runtime image needs only Node, dist/ and the
# task files (read at start).
FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 TASKS_DIR=/app/tasks LOG_FORMAT=json
WORKDIR /app
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/packages/tasks/tasks ./tasks
USER node
EXPOSE 4000
CMD ["node", "--enable-source-maps", "dist/index.cjs"]
