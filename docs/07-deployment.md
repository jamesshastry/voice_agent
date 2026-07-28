# Deployment

## Current deployment readiness

This is the deployment runbook for the repository. The application code is
ready to build, but the repository does **not** currently include the three
deployment artifacts shown later in this guide:

- root `Dockerfile`
- root `fly.toml`
- `apps/web/vercel.json`

Create those files from the examples below before the first deployment. The
GitHub Actions workflow is optional and should be added only after a successful
manual Fly deployment.

The current backend also does not validate Twilio webhook signatures. Treat the
first deployment as a private alpha; add signature validation before exposing
the number as a production service.

## Overview

| Layer | v1 / first deploy | v2 (multi-user, scale) |
|---|---|---|
| Frontend (`apps/web`) | **Vercel** (static Vite deployment) | Same |
| Backend (`apps/server`) | **Fly.io** (single always-on Machine) | Fly.io (paid, scale up) |
| Database | **Neon Postgres** (free tier) | Neon Postgres (paid tier when needed) |
| Secrets | Vercel env vars + `flyctl secrets set` | Same |
| CI/CD | GitHub → Vercel (auto on push) + GitHub Actions → `flyctl deploy` | Same |
| Observability | Fly logs | + Sentry, Better Stack, structured logging |
| Estimated infra cost | Vercel and Neon can start free; Fly usage is billed | ~$10-30/month, depending on usage |

(Twilio and OpenAI usage will usually dominate cost, with Fly infrastructure
billed separately.)

## Why this split

### Why Vercel for the frontend, but not the backend

Vercel is an excellent fit for the static React/Vite frontend: it provides a
global CDN, Git-based deployments, preview URLs, and atomic rollbacks. The
backend, however, is a continuously running service rather than a collection
of short-lived request handlers. It needs:

- Long-lived **WebSocket connections** to Twilio Media Streams (the
  audio bridge stays open for the duration of every phone call —
  potentially many minutes)
- Long-lived WebSocket connections to OpenAI Realtime (same reason)
- Continuously-running workers (`TaskWorker`, `ScheduleQueue` with
  `setTimeout`-based retries)
- Stable HTTPS endpoints for Twilio webhooks
- A persistent Postgres database outside the application process

Vercel Functions can handle ordinary HTTP endpoints, but they are not the
right runtime for this service's inbound WebSocket server, process-local
workers, timers, and in-memory event bus. Deploy only `apps/web` to Vercel;
deploy `apps/server` to Fly.io.

### Why Fly.io for the backend

- **WebSockets work natively.** No special config; both `wss://` to
  the OpenAI Realtime API and `wss://` from Twilio Media Streams to
  our `/twilio/media-stream/:attemptId` route function as expected.
- **No app-local database state** — Fly runs the long-lived Node process and
  connects to Neon over `DATABASE_URL`, so deploys and restarts do not risk a
  local SQLite file.
- **Always-on process.** A Fly Machine can remain available for workers and
  incoming calls. Configure at least one running Machine; do not rely on
  scale-to-zero for the voice backend.
- **Container control.** CPU, memory, region, health checks, and process
  lifecycle are explicit. Fly usage is billed; consult current Fly pricing
  rather than relying on legacy free-tier allowances.
- **Single binary deploy** — one Dockerfile, `flyctl deploy`, done.

### Why Vercel for the frontend instead of serving it from Fly

You could serve the React build statically from the Fly container —
removes one host. But:

- Vercel serves static assets through a global CDN
- Vercel provides atomic deployments and rollbacks
- Vercel auto-deploys preview branches with shareable URLs
- Frontend redeploys are zero-impact on the backend (no container
  restart that would drop in-flight call sessions)

The split is worth the tiny overhead of CORS configuration.

### Why Neon Postgres from the first deploy

- It avoids a future SQLite → Postgres migration and keeps development,
  preview, and production on the same database engine.
- Neon's free tier covers this project's v1 scale, while branching gives clean
  preview/dev databases without running Postgres inside Fly.
- Prisma has first-class Postgres support, and `prisma migrate deploy` maps
  cleanly to the deployment path.
- Fly can stay focused on the always-on backend process and WebSockets instead
  of also owning durable database storage.

## Prerequisites

- Node.js 20.10 or newer and npm
- A GitHub repository containing this project
- A Neon Postgres database
- A Twilio account with a voice/SMS-capable number
- An OpenAI API key with Realtime API access
- Vercel and Fly.io accounts
- `vercel` and `flyctl` installed locally

Run the local release checks from the repository root before deploying:

```bash
npm ci
npm run typecheck
npm run build
```

## Setup steps

### 1. GitHub repo

Push a clean, verified revision to GitHub. Do not deploy uncommitted local
changes.

### 2. Vercel (frontend)

```bash
npm install -g vercel
vercel login
vercel link --cwd apps/web
```

The recommended setup is the Vercel dashboard:
1. Add New → Project → import the GitHub repository
2. Root Directory: `apps/web`
3. Framework Preset: Vite
4. Install Command: `npm install --prefix ../..`
5. Build Command: `npm run build`
6. Output Directory: `dist`
7. Environment variable: `VITE_API_BASE_URL` = your Fly backend URL

`VITE_API_BASE_URL` is embedded at build time. Redeploy the frontend after
changing it. Set it for Production and for any Preview environment that should
talk to the deployed backend.

Create `apps/web/vercel.json` so direct visits to React Router routes do not
return a Vercel 404:

```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]
}
```

Do not configure `apps/server` as the Vercel project root. A clean server
build may succeed there, but the resulting runtime cannot provide the
long-lived WebSockets and background process this application requires.

The server currently accepts one explicit `WEB_ORIGIN`. Production works with
the production Vercel URL, but arbitrary per-branch Vercel preview URLs will be
blocked by CORS. Treat previews as build/visual checks until the server supports
an origin allowlist or a stable preview alias.

### 3. Fly.io backend artifacts

Create a root `Dockerfile`. It builds the server from the npm workspace and
keeps the Prisma CLI available for the Fly release migration:

```dockerfile
FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci

COPY apps/server apps/server
RUN npm run build -w apps/server

ENV NODE_ENV=production
ENV SERVER_HOST=0.0.0.0
ENV SERVER_PORT=3000

EXPOSE 3000
CMD ["npm", "run", "start", "-w", "apps/server"]
```

Create a root `fly.toml`, replacing the app name and region if needed:

```toml
app = "voice-agent"
primary_region = "sjc"

[build]
  dockerfile = "Dockerfile"

[env]
  NODE_ENV = "production"
  SERVER_HOST = "0.0.0.0"
  SERVER_PORT = "3000"

[deploy]
  release_command = "npx prisma migrate deploy --schema apps/server/prisma/schema.prisma"

[http_service]
  internal_port = 3000
  force_https = true
  auto_stop_machines = "off"
  auto_start_machines = true
  min_machines_running = 1
  processes = ["app"]

  [[http_service.checks]]
    method = "GET"
    path = "/healthz"
    interval = "30s"
    timeout = "5s"
    grace_period = "20s"

[[vm]]
  cpu_kind = "shared"
  cpus = 1
  memory = "512mb"
```

### 4. Fly.io backend deployment

```bash
brew install flyctl
flyctl auth login
cd /path/to/voice_agent
flyctl launch --no-deploy
# Use the existing root Dockerfile and fly.toml.
# Decline Fly Postgres and Redis; this project uses Neon and an in-process queue.
flyctl secrets set \
  OPENAI_API_KEY=sk-... \
  OPENAI_REALTIME_MODEL=gpt-realtime \
  OPENAI_REALTIME_VOICE=marin \
  OPENAI_TEXT_MODEL=gpt-4o-mini \
  TWILIO_ACCOUNT_SID=AC... \
  TWILIO_AUTH_TOKEN=... \
  TWILIO_PHONE_NUMBER=+1... \
  SEED_USER_NAME=James \
  SEED_USER_PHONE_E164=+1... \
  SEED_USER_EMAIL=james@example.com \
  PUBLIC_BASE_URL=https://voice-agent.fly.dev \
  DATABASE_URL='postgresql://USER:PASSWORD@HOST/DB?sslmode=require' \
  WEB_ORIGIN=https://your-project.vercel.app
flyctl deploy
```

The `[deploy]` release command runs committed Prisma migrations before the new
Machine becomes active. After the first successful deployment, seed the single
v1 user once:

```bash
flyctl ssh console -C "node apps/server/dist/seed.js"
```

Do not rerun the seed command if you have already created and customized the
operator profile.

### 5. Twilio webhooks

In the Twilio console, point your number's webhooks at the Fly URL:

- **A CALL COMES IN** → `POST https://voice-agent.fly.dev/twilio/voice/inbound`
- **A MESSAGE COMES IN** → `POST https://voice-agent.fly.dev/twilio/sms/inbound`

Do not configure the number-level call-status or message-status fields. The app
sets per-call and per-message callback URLs programmatically so they contain the
attempt or message context needed by the webhook handlers.

### 6. Verify the first deployment

```bash
curl --fail --silent https://voice-agent.fly.dev/healthz
curl --fail --silent https://your-project.vercel.app
flyctl status
flyctl logs
```

Confirm that `/healthz` returns `"ok": true` and `"db": true`. The endpoint
currently returns HTTP 200 even when `db` is false, so inspect the JSON body;
the Fly HTTP check alone does not prove database connectivity.

Then perform these controlled checks:

1. Open the Vercel app and confirm the API-backed screens load.
2. Add a test business and person.
3. Call the Twilio number and confirm the inbound webhook responds.
4. Run one outbound call to a phone you control.
5. Confirm Twilio status callbacks update the task detail screen.
6. Only then test an information-only call to a real business.

### 7. Custom domains (optional)

- Vercel: add `app.yoursite.com` in Project Settings → Domains
- Fly: `flyctl certs create api.yoursite.com` → CNAME to `<app>.fly.dev`
- Update `VITE_API_BASE_URL` and `PUBLIC_BASE_URL` accordingly

## CI/CD

### GitHub Actions for Fly

After a successful manual Fly deployment, create
`.github/workflows/deploy-server.yml`:

```yaml
name: Deploy server
on:
  push:
    branches: [main]
    paths:
      - 'apps/server/**'
      - 'package.json'
      - 'package-lock.json'
      - 'tsconfig.base.json'
      - 'Dockerfile'
      - 'fly.toml'
      - '.github/workflows/deploy-server.yml'
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: superfly/flyctl-actions/setup-flyctl@master
      - run: flyctl deploy --remote-only --config fly.toml
        env:
          FLY_API_TOKEN: ${{ secrets.FLY_API_TOKEN }}
```

### Vercel auto-deploys on push (no Actions needed)

Configure the repository through Vercel's Git integration. Pushes to `main`
deploy production; pull requests receive preview deployments.

Useful inspection and rollback commands:

```bash
vercel ls
vercel inspect <deployment-url>
vercel logs <deployment-url>
vercel rollback
```

To release a tested preview without rebuilding, use
`vercel promote <deployment-url>`.

## Operational notes

### CORS

Server must allow the Vercel production origin. Configure the Fastify CORS
plugin reading `WEB_ORIGIN` env var (set on Fly to
`https://app.yoursite.com`).

### Health checks

The supplied `fly.toml` uses `GET /healthz`. The endpoint reports database
connectivity in its JSON response, but currently returns HTTP 200 for both
`db: true` and `db: false`. Use logs and response-body monitoring for database
alerts until the endpoint returns a failing status when the database is down.

### Rollback

Vercel supports instant rollback from the Deployments dashboard. For Fly:

```bash
flyctl releases
flyctl deploy --image <previous-image-reference>
```

Application rollback does not reverse a database migration. Before applying a
destructive migration, create a Neon restore point or branch and document the
corresponding reverse migration.

### Scaling

When you outgrow the initial deployment:
- Backend: `flyctl scale memory 1024` (1GB RAM) or
  `flyctl scale count 2` for redundancy. Note: scaling out backend to
  >1 instance breaks the in-process `EventBus` and `ScheduleQueue` —
  you'll need BullMQ + Redis (already planned for v2).
- Database: move Neon to a paid tier or tune connection pooling when usage
  exceeds the included allowance.

### Backups

Use Neon's backup/restore and PITR options as the project moves beyond the
free tier. For v1, periodically export logical backups before risky migrations.

### Cost ceilings to watch

- Twilio: ~$0.013/min outbound voice US, $0.0079/SMS. A 5-call task
  with ~3 min average = ~$0.20/task.
- OpenAI Realtime: ~$0.06/min input audio, $0.24/min output. Same task
  ~$1.50/task.
- Fly: billed according to Machine size, uptime, storage, and network usage.

So fully-automated, **typical task cost is around $1.50-$2** —
dominated by OpenAI Realtime audio output.
