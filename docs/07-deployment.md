# Deployment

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

## Setup steps (when ready to deploy)

### 1. GitHub repo

```bash
cd voice_agent
git init
git add .
git commit -m "Initial scaffold"
gh repo create voice-agent --private --source=. --push
```

### 2. Vercel (frontend)

```bash
npm install -g vercel
vercel login
vercel link
```

The recommended setup is the Vercel dashboard:
1. Add New → Project → import the GitHub repository
2. Root Directory: `apps/web`
3. Framework Preset: Vite
4. Build Command: `npm run build`
5. Output Directory: `dist`
6. Environment variable: `VITE_API_BASE_URL` = your Fly URL

Do not configure `apps/server` as the Vercel project root. A clean server
build may succeed there, but the resulting runtime cannot provide the
long-lived WebSockets and background process this application requires.

### 3. Fly.io (backend)

```bash
brew install flyctl
flyctl auth login
cd apps/server
flyctl launch                          # creates fly.toml
# - Choose org, region (sjc / ord recommended for US Twilio latency)
# - Decline Fly Postgres prompt (we use Neon)
# - Decline Redis prompt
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
  DATABASE_URL=postgresql://USER:PASSWORD@HOST/DB?sslmode=require
flyctl deploy
```

Create the Neon project/database before setting `DATABASE_URL`. Run Prisma
migrations against Neon with `prisma migrate deploy` during deploy/CI.

### 4. Twilio webhooks

In the Twilio console, point your number's webhooks at the Fly URL:

- **A CALL COMES IN** → `POST https://voice-agent.fly.dev/twilio/voice/inbound`
- **CALL STATUS CHANGES** → `POST https://voice-agent.fly.dev/twilio/voice/status`
- **A MESSAGE COMES IN** → `POST https://voice-agent.fly.dev/twilio/sms/inbound`
- **MESSAGE STATUS CHANGES** → `POST https://voice-agent.fly.dev/twilio/sms/status`

### 5. Custom domains (optional)

- Vercel: add `app.yoursite.com` in Project Settings → Domains
- Fly: `flyctl certs create api.yoursite.com` → CNAME to `<app>.fly.dev`
- Update `VITE_API_BASE_URL` and `PUBLIC_BASE_URL` accordingly

## CI/CD

### GitHub Actions for Fly

`.github/workflows/deploy-server.yml`:

```yaml
name: Deploy server
on:
  push:
    branches: [main]
    paths:
      - 'apps/server/**'
      - 'package.json'
      - '.github/workflows/deploy-server.yml'
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: superfly/flyctl-actions/setup-flyctl@master
      - run: flyctl deploy --remote-only --config apps/server/fly.toml
        env:
          FLY_API_TOKEN: ${{ secrets.FLY_API_TOKEN }}
```

### Vercel auto-deploys on push (no Actions needed)

Configure the repository through Vercel's Git integration. Pushes to `main`
deploy production; pull requests receive preview deployments.

## Operational notes

### CORS

Server must allow the Vercel production origin. Configure the Fastify CORS
plugin reading `WEB_ORIGIN` env var (set on Fly to
`https://app.yoursite.com`).

### Health checks

Fly.io defaults to TCP health checks. We expose `GET /healthz` for an
HTTP check that also verifies DB connectivity.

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
