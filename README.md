# Voice Agent

Voice Agent is a single-user voice/SMS operator console. It can create outreach tasks, manage people and businesses, run Twilio-backed voice/SMS workflows, and compare voice architecture experiment runs from either the CLI or the web UI.

Supported task playbooks include group coordination, doctor appointments, and
automotive quote collection or service booking with explicit authorization
limits.

The repo is a Node/TypeScript monorepo with:

- `apps/server`: Fastify API, Prisma/Postgres data model, Twilio webhooks, workers, and experiment runner.
- `apps/web`: Vite/React web console built with ASTRYX components.
- `fixtures`: replay scenarios for experimentation.
- `docs`: product requirements, architecture, flows, deployment notes, and experimentation design.

## Prerequisites

- Node.js `>=20.10`
- npm
- Postgres database. Neon Postgres is the intended default; local Postgres also works.
- OpenAI API key.
- Twilio account and phone number if you want phone/SMS flows to run.
- A public tunnel such as ngrok for Twilio webhooks during local development.

## Install

```bash
npm install
```

## Configure Environment

Create a local environment file from the example:

```bash
cp .env.example .env
```

Fill in the required values:

```bash
PUBLIC_BASE_URL=https://your-subdomain.ngrok.app
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DB?sslmode=require
OPENAI_API_KEY=sk-proj-xxxxx
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=your-auth-token
TWILIO_PHONE_NUMBER=+15551234567
SEED_USER_NAME=Your Name
SEED_USER_PHONE_E164=+15551234567
SEED_USER_EMAIL=you@example.com
```

Optional experiment providers:

```bash
DEEPGRAM_API_KEY=
ELEVENLABS_API_KEY=
ELEVENLABS_VOICE_ID=
CARTESIA_API_KEY=
ANTHROPIC_API_KEY=
```

The server will not start until the required env vars are present. The web app can start without them, but API-backed screens will show backend connection errors until `apps/server` is running.

## Database Setup

Generate Prisma client, apply migrations, and seed the single v1 user:

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
```

The Prisma datasource is Postgres. SQLite is no longer the target.

## Run Locally

Start server and web together:

```bash
npm run dev
```

Or run them separately:

```bash
npm run dev -w apps/server
npm run dev -w apps/web
```

Default local URLs:

- Web: `http://localhost:5173`
- API: `http://localhost:3000`

The Vite dev server proxies `/api` to `http://localhost:3000`.

## Twilio Local Webhooks

For phone/SMS flows, expose the server with a tunnel:

```bash
ngrok http 3000
```

Set `PUBLIC_BASE_URL` in `.env` to the HTTPS ngrok URL, then configure Twilio webhooks to point at that public base URL. See [docs/07-deployment.md](docs/07-deployment.md) for deployment and webhook notes.

## Experimentation

The experimentation framework supports both CLI and web entrypoints using the
same backend. Its purpose is to help teams make voice-agent decisions with
evidence: architecture, provider, runtime path, turn-taking, naturalness, cost,
tool reliability, and production-readiness tradeoffs.

Start with these docs before adding new experiment features:

- [docs/09-sandbox-design-plan.md](docs/09-sandbox-design-plan.md) explains the
  decision framework, basic vs advanced decisions, and target sandbox modules.
- [docs/10-sandbox-implementation-plan.md](docs/10-sandbox-implementation-plan.md)
  describes the phased build plan and current gaps.
- [docs/11-decision-teaching-module.md](docs/11-decision-teaching-module.md)
  explains each decision and tradeoff for newcomers and experienced builders.

Run replay experiments from the CLI:

```bash
npm run experiment:replay
```

Start from a decision template:

```bash
EXPERIMENT_DECISION=s2s-vs-cascaded EXPERIMENT_N=8 npm run experiment:replay
```

Optional CLI overrides:

```bash
EXPERIMENT_ARMS=baseline,cascaded-openai \
EXPERIMENT_SCENARIOS=coaching_reflective,quick_scheduling_qa \
npm run experiment:replay
```

Replay runs require WAV fixture audio for each selected scenario. The runner now
fails loudly if selected fixture files are missing. For local smoke tests on
macOS, generate synthetic fixture audio from scenario transcripts:

```bash
npm run fixtures:generate
```

Those generated files are useful for development only. Use real recorded or
carefully produced fixtures for decision-grade results.

Use the web UI:

```bash
npm run dev
open http://localhost:5173/experiments
```

Replay fixtures live under [fixtures/scenarios](fixtures/scenarios). The default web selection is anchor-first:

- `coaching_reflective`
- `doctor_appointment`
- `difficult_conversation`

Provider-gated arms are skipped by the server when their optional API keys are missing.

## Live Avatars

The live page at `/experiments/live` lets a person talk to Anam or to voice
only, with the same brain, voice, and script. It shows what is ready, what a
call can cost, and which keys are missing, so adding a face should not need a
code change. The plan is [docs/13-live-avatar-experiments.md](docs/13-live-avatar-experiments.md).

A worker runs the call, because a web server can't sit and wait for rooms.
Locally, that's one more command:

```bash
npm run worker:install
npm run dev          # server and web
npm run dev:worker   # LiveKit worker, in another terminal
```

On a host, the shape is two pieces. Vercel can run the console and API, while
LiveKit Cloud runs `apps/voice-worker`, because serverless functions don't
wait for jobs. Set `LIVE_API_URL` on the worker to the deployed API, and note
the worker region next to any delay you report.

Keep the deployment private. There's no login by design, so anyone who can
open the link can spend your provider minutes. Caps still refuse calls when a
day or a monthly budget is spent, and they refuse when the database is quiet.

Nothing gets recorded. The transcript and timings stay in `LiveSession`.
Ratings, rival faces, and the comparison report come next.

## Quality Checks

Run typecheck:

```bash
npm run typecheck
```

Build everything:

```bash
npm run build
```

## Design System Notes

The web app uses ASTRYX. React is pinned to React 19 because ASTRYX depends on React 19 runtime exports.

ASTRYX setup is already wired in `apps/web/src/main.tsx`:

```ts
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
```

Project design context lives in:

- [apps/web/PRODUCT.md](apps/web/PRODUCT.md)
- [apps/web/DESIGN.md](apps/web/DESIGN.md)
- [apps/web/.impeccable](apps/web/.impeccable)

Before adding new UI, prefer ASTRYX discovery commands:

```bash
npx astryx build "describe the UI you are building"
npx astryx component Button
npx astryx docs tokens
```

## Useful Docs

- [docs/00-requirements.md](docs/00-requirements.md)
- [docs/02-architecture.md](docs/02-architecture.md)
- [docs/03-data-model.md](docs/03-data-model.md)
- [docs/04-flows.md](docs/04-flows.md)
- [docs/07-deployment.md](docs/07-deployment.md)
- [docs/08-experimentation-prompt.md](docs/08-experimentation-prompt.md)
- [docs/09-sandbox-design-plan.md](docs/09-sandbox-design-plan.md)
- [docs/10-sandbox-implementation-plan.md](docs/10-sandbox-implementation-plan.md)
- [docs/11-decision-teaching-module.md](docs/11-decision-teaching-module.md)

## Troubleshooting

`Invalid environment variables`

The server validates env vars on boot. Compare your `.env` with `.env.example` and fill every required value.

`API request failed: 500` in the web app

Usually the API server is not running, cannot reach Postgres, or is missing required env vars. Start `apps/server` and check its terminal output.

Experiment run starts but some arms are missing

The server skips arms that require optional provider keys. Add the relevant `DEEPGRAM_*`, `ELEVENLABS_*`, `CARTESIA_API_KEY`, or `ANTHROPIC_API_KEY` values and start a new run.
