# Deployment

## Overview

| Layer | v1 / first deploy | v2 (multi-user, scale) |
|---|---|---|
| Frontend (`apps/web`) | **Netlify** (free tier) | Same |
| Backend (`apps/server`) | **Fly.io** (free tier, ~3 small VMs) | Fly.io (paid, scale up) |
| Database | **SQLite on Fly persistent volume** (free) | **Neon Postgres** (free tier → paid) |
| Secrets | Netlify env vars + `flyctl secrets set` | Same |
| CI/CD | GitHub → Netlify (auto on push) + GitHub Actions → `flyctl deploy` | Same |
| Observability | Fly logs | + Sentry, Better Stack, structured logging |
| Estimated infra cost | **$0/month** (within free tiers) | ~$10-30/month |

(Twilio + OpenAI are the only metered costs and are independent of host.)

## Why this split

### Why NOT Netlify alone

Netlify is built for static sites + short-lived serverless functions
(execution caps at 10s on the free tier, 26s on Pro). The backend needs:

- Long-lived **WebSocket connections** to Twilio Media Streams (the
  audio bridge stays open for the duration of every phone call —
  potentially many minutes)
- Long-lived WebSocket connections to OpenAI Realtime (same reason)
- Continuously-running workers (`TaskWorker`, `ScheduleQueue` with
  `setTimeout`-based retries)
- Stable HTTPS endpoints for Twilio webhooks (Netlify functions are
  fine for this part, but the WebSockets aren't)
- Persistent database (Netlify has no DB; everything is ephemeral)

Cloudflare Workers / Vercel serverless face the same fundamental
mismatch.

### Why Fly.io for the backend

- **WebSockets work natively.** No special config; both `wss://` to
  the OpenAI Realtime API and `wss://` from Twilio Media Streams to
  our `/twilio/media-stream/:attemptId` route function as expected.
- **Persistent volumes** mean SQLite "just works" — the file is on
  disk and survives deploys. No need to provision Postgres for v1.
- **Always-on** — Render's free tier sleeps after 15 min of inactivity,
  which kills the `TaskWorker` and breaks any Realtime session
  mid-call. Fly's free tier doesn't sleep.
- **Generous free tier** — 3 small shared-cpu-1x VMs (256MB RAM each)
  + 3GB persistent volume + 160GB outbound transfer per month.
  Enough for v1.
- **Single binary deploy** — one Dockerfile, `flyctl deploy`, done.

### Why Netlify for the frontend (vs. serving from Fly)

You could serve the React build statically from the Fly container —
removes one host. But:

- Netlify has a global CDN; Fly's static serving is just one region
- Netlify has instant atomic rollbacks
- Netlify auto-deploys preview branches with shareable URLs
- Frontend redeploys are zero-impact on the backend (no container
  restart that would drop in-flight call sessions)

The split is worth the tiny overhead of CORS configuration.

### Why SQLite on Fly volume → Neon later

- v1 is single-user. SQLite handles 1 user's load forever.
- Migrating Prisma from SQLite to Postgres is one-line schema change
  (`provider = "postgresql"`) + one-line URL change. Migrations
  re-run cleanly.
- No reason to pay for managed Postgres or maintain a Postgres
  container until multi-user is real.
- When the time comes, **Neon** is recommended over Fly Postgres
  because it's serverless (auto-scales to zero, free tier covers
  small projects), branching for preview environments, and Prisma
  has first-class support.

## Setup steps (when ready to deploy)

### 1. GitHub repo

```bash
cd voice_agent
git init
git add .
git commit -m "Initial scaffold"
gh repo create voice-agent --private --source=. --push
```

### 2. Netlify (frontend)

```bash
npm install -g netlify-cli
netlify login
netlify init                          # link to GitHub repo
# Build command: npm run build -w apps/web
# Publish dir:   apps/web/dist
# Set env: VITE_API_BASE_URL=https://api.yoursite.com
```

Or use Netlify UI:
1. New site from Git → pick repo
2. Base directory: `apps/web`
3. Build command: `npm install --prefix ../.. && npm run build -w apps/web`
4. Publish directory: `apps/web/dist`
5. Environment variables: `VITE_API_BASE_URL` = your Fly URL

### 3. Fly.io (backend)

```bash
brew install flyctl
flyctl auth login
cd apps/server
flyctl launch                          # creates fly.toml
# - Choose org, region (sjc / ord recommended for US Twilio latency)
# - Decline Postgres prompt (we use SQLite on volume)
# - Decline Redis prompt
flyctl volumes create voice_agent_data --size 1 --region sjc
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
  DATABASE_URL=file:/data/voice_agent.db
flyctl deploy
```

`fly.toml` mounts the volume at `/data` so SQLite lives there and
persists across deploys.

### 4. Twilio webhooks

In the Twilio console, point your number's webhooks at the Fly URL:

- **A CALL COMES IN** → `POST https://voice-agent.fly.dev/twilio/voice/inbound`
- **CALL STATUS CHANGES** → `POST https://voice-agent.fly.dev/twilio/voice/status`
- **A MESSAGE COMES IN** → `POST https://voice-agent.fly.dev/twilio/sms/inbound`
- **MESSAGE STATUS CHANGES** → `POST https://voice-agent.fly.dev/twilio/sms/status`

### 5. Custom domains (optional)

- Netlify: add `app.yoursite.com` → CNAME to `<your-site>.netlify.app`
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

### Netlify auto-deploys on push (no Actions needed)

Configured via Netlify's Git integration; nothing to set up beyond the
initial `netlify init`.

## Operational notes

### CORS

Server must allow the Netlify origin. Configured via Fastify CORS
plugin reading `WEB_ORIGIN` env var (set on Fly to
`https://app.yoursite.com`).

### Health checks

Fly.io defaults to TCP health checks. We expose `GET /healthz` for an
HTTP check that also verifies DB connectivity.

### Scaling

When you outgrow free tier:
- Backend: `flyctl scale memory 1024` (1GB RAM) or
  `flyctl scale count 2` for redundancy. Note: scaling out backend to
  >1 instance breaks the in-process `EventBus` and `ScheduleQueue` —
  you'll need BullMQ + Redis (already planned for v2).
- Database: migrate to Neon Postgres before scaling out.

### Backups

Fly volumes have nightly snapshots free. For SQLite specifically:
add a cron task that copies the DB file to S3 / R2 daily for safety.
v2 with Postgres uses Neon's PITR (point-in-time recovery).

### Cost ceilings to watch

- Twilio: ~$0.013/min outbound voice US, $0.0079/SMS. A 5-call task
  with ~3 min average = ~$0.20/task.
- OpenAI Realtime: ~$0.06/min input audio, $0.24/min output. Same task
  ~$1.50/task.
- Fly: free until traffic exceeds free tier limits.

So fully-automated, **typical task cost is around $1.50-$2** —
dominated by OpenAI Realtime audio output.
