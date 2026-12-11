# ADR 0003: Docker images and compose stack

- Status: Accepted
- Date: 2026-12-11

## Context

`pnpm install && docker compose up` must give a running stack, and the same images should later be deployable. The repository sits next to a `reference/` folder that holds participant data and secrets.

## Decision

- `docker compose up` builds production images from multi-stage Dockerfiles: `node:24-slim`, pnpm through corepack, and `pnpm install --frozen-lockfile` filtered to the app being built.
- The API image holds only the esbuild bundle. The web image uses the Next.js standalone output. Both run as the non-root `node` user.
- MongoDB 8 keeps its data in a named volume (`mongo-data`). Health checks make the API wait for MongoDB and the web app wait for the API.
- Every port is published on 127.0.0.1 only.
- `.dockerignore` keeps `reference/`, `.git`, `.env` files, docs and build output out of the build context.
- For daily development, run only MongoDB in Docker (`docker compose up -d mongo`) and the apps with `pnpm dev`, which reloads on change.

## Consequences

- Images are about 360–400 MB, mostly the Node base image. A distroless base could shrink them later.
- Changing `API_INTERNAL_URL` needs a rebuild of the web image.
- CI builds and starts the whole stack on every push, so a broken Dockerfile shows up straight away.
- `docker compose down -v` deletes the local database volume.
