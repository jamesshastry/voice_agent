# syntax=docker/dockerfile:1
# The live worker image, for LiveKit Cloud agent hosting. Chaijai runs the
# same shape in production.
ARG NODE_VERSION=22
FROM node:${NODE_VERSION}-slim AS base

# The LiveKit native core reads the system trust store.
RUN apt-get update -qq && apt-get install --no-install-recommends -y ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ARG UID=10001
RUN adduser --disabled-password --gecos "" --home "/app" --shell "/sbin/nologin" --uid "${UID}" appuser \
  && chown -R appuser:appuser /app
USER appuser

COPY --chown=appuser:appuser package.json package-lock.json ./
RUN npm ci

COPY --chown=appuser:appuser tsconfig.json ./
COPY --chown=appuser:appuser src ./src
RUN npm run build
RUN node dist/agent.js download-files
RUN npm prune --omit=dev

ENV NODE_ENV=production
CMD ["node", "dist/agent.js", "start"]
