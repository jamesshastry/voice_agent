# Architecture

## Architectural principles

1. **Two distinct agent personas, not one.** Orchestrator (talks to user)
   and Outreach (talks to a single group member) have different prompts,
   different tools, different success criteria. Treat them separately even
   though they share infrastructure.

2. **State changes propagate via events, not direct calls.** An in-process
   `EventEmitter` decouples Dispatcher from TaskWorker from Notifier.
   Anyone who cares can subscribe; nobody has to import everyone else.

3. **Pure state machines for status transitions.** Task, TaskTarget, and
   CallAttempt modules compute legal next states in `state/`; orchestration and
   tool modules persist the returned value.

4. **Interfaces over implementations where v2 will swap them.** The
   `ScheduleQueue` interface is in-memory now and can be replaced by BullMQ
   later without changing playbooks.

5. **Persistence-first.** Every meaningful event writes to Postgres before
   side effects fan out. If the server crashes mid-task, restart picks up
   from DB state (minus the in-memory queue).

## Component map

```
                            ┌─────────────────────────────────┐
                            │         BROWSER (you)            │
                            │  ┌──────────────────────────┐   │
                            │  │  React app                │   │
                            │  │  ├─ Voice chat (WebRTC)  │   │
                            │  │  ├─ Contacts page        │   │
                            │  │  ├─ Tasks dashboard       │   │
                            │  │  └─ Task detail view      │   │
                            │  └──────────────────────────┘   │
                            └─────────┬───────────────────────┘
                                       │ HTTPS + SSE + WebRTC
                                       ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                       NODE / TYPESCRIPT SERVER                            │
│                                                                           │
│   ┌─────────────────────────────────────────────────────────────────┐    │
│   │  EDGE LAYER (Fastify)                                            │    │
│   │   /api/targets     /api/tasks    /api/events (SSE)                │    │
│   │   /api/sessions/orchestrator  ← mints OpenAI ephemeral tokens    │    │
│   │   /twilio/voice/*  /twilio/sms/*  ← Twilio webhooks               │    │
│   │   ws://twilio/media-stream/:attemptId  ← Twilio Media Streams    │    │
│   └─────────────────────────────────────────────────────────────────┘    │
│                                  │                                         │
│   ┌──────────────────────────────┼──────────────────────────────────┐    │
│   │  AGENT LAYER                 │                                   │    │
│   │                                                                   │    │
│   │   ┌──────────────────┐    ┌──────────────────┐                   │    │
│   │   │  Orchestrator     │    │  Outreach        │                   │    │
│   │   │  (talks to user)  │    │  (talks to       │                   │    │
│   │   │                   │    │   group member)  │                   │    │
│   │   │  Tools:           │    │  Tools:          │                   │    │
│   │   │   propose/create  │    │   record_response│                   │    │
│   │   │   list_targets    │    │   mark_unavail   │                   │    │
│   │   │   get_task_status │    │   confirm_cb     │                   │    │
│   │   │   cancel_task     │    │   end_call       │                   │    │
│   │   └────────┬──────────┘    └────────┬─────────┘                   │    │
│   │            │                         │                            │    │
│   │   ┌────────▼─────────────────────────▼──────────┐                 │    │
│   │   │  RealtimeSession + MediaBridge              │                 │    │
│   │   │  (audio format conv, OpenAI WS, tool I/O)   │                 │    │
│   │   └─────────────────────────────────────────────┘                 │    │
│   └───────────────────────────────────────────────────────────────────┘    │
│                                  │                                         │
│   ┌──────────────────────────────┼──────────────────────────────────┐    │
│   │  ORCHESTRATION LAYER         │                                   │    │
│   │                                                                   │    │
│   │   ┌──────────────┐   ┌──────────────┐   ┌──────────────┐        │    │
│   │   │ TaskWorker   │──▶│ Outreach     │──▶│ ScheduleQueue│        │    │
│   │   │ (state loop) │   │ Dispatcher   │   │ (in-mem)     │        │    │
│   │   └──────┬───────┘   └──────┬───────┘   └──────────────┘        │    │
│   │          │                   │                                    │    │
│   │   ┌──────▼───────┐   ┌──────▼───────┐   ┌──────────────┐        │    │
│   │   │ Notifier     │   │ Callback     │   │ EventBus     │        │    │
│   │   │ (call back   │   │ Router       │   │ (in-proc)    │        │    │
│   │   │  the user)   │   │ (inbound→ctx)│   │              │        │    │
│   │   └──────────────┘   └──────────────┘   └──────┬───────┘        │    │
│   └────────────────────────────────────────────────┼─────────────────┘    │
│                                                     │                       │
│   ┌─────────────────────────────────────────────────┼─────────────────┐    │
│   │  PERSISTENCE                                    │                  │    │
│   │   Prisma + Postgres                             │                  │    │
│   │   targets, tasks, task targets, attempts,        │                  │    │
│   │   messages, responses                           │                  │    │
│   └─────────────────────────────────────────────────┼─────────────────┘    │
│                                                     │                       │
└─────────────────────────────────────────────────────┼───────────────────────┘
                                                      │
                          ┌───────────────────────────┴───────────────────────┐
                          ▼                                                    ▼
                ┌──────────────────┐                              ┌──────────────────┐
                │   OpenAI         │                              │   Twilio         │
                │   Realtime API   │                              │   Voice + SMS    │
                │   (gpt-realtime) │                              │   + Media Stream │
                └──────────────────┘                              └─────────┬────────┘
                                                                            │
                                                                            ▼
                                                                  ┌──────────────────┐
                                                                  │  PSTN / mobile   │
                                                                  │  networks        │
                                                                  └──────────────────┘
```

## Module breakdown

### `web/` — frontend (Vite + React + TS, Vercel-deployable)

Pages:
- **People page** — CRUD for person targets (address book)
- **Businesses page** — CRUD for business targets (directory: name,
  phone, IVR hints, hours, notes)
- **Profile page** — user credentials vault (name, phone, DOB,
  insurance provider + member ID, default reason for visit)
- **New task page** — task kind picker, then per-kind form:
  - `group_coordination`: event context + person picker + per-person ask
  - `doctor_appointment`: business picker + appointment params (reason,
    date window, time of day, urgency, provider preference)
  - `automotive_service`: quote collection or bounded service booking,
    vehicle details, selected shops, date window, and diagnostic-fee cap
  - Optional voice pre-fill panel (WebRTC + Realtime Orchestrator)
- **Tasks dashboard** — list of all tasks with live status (SSE),
  filterable by kind
- **Task detail page** — per-target transcript, captured response,
  retry button, conversation timeline

Voice pre-fill is a side panel on the New task page. Click mic → talk
→ Orchestrator agent infers task kind, calls `propose_task` tool with
structured form data → form populates → user reviews and submits via
standard POST.

Frontend is a static SPA that talks to the server via REST + SSE +
WebRTC (browser-to-OpenAI direct, no proxy). Vercel deploys this
trivially. Backend lives elsewhere (see Hosting).

### `server/api/` — Fastify routes

- `POST /api/sessions/orchestrator` → mints ephemeral OpenAI Realtime token
- `GET|POST|PUT|DELETE /api/targets`
- `GET|POST /api/tasks`, `GET|DELETE /api/tasks/:id`
- `POST /api/tasks/:id/targets/:taskTargetId/retry` → immediate manual retry
- `POST /api/conversations`, `/api/conversations/:id/turns`, and
  `/api/conversations/:id/end` → persist browser Realtime history
- `GET /api/events` → SSE stream
- Twilio webhooks:
  - `POST /twilio/voice/inbound` → entry point for any inbound call (→ Callback Router)
  - `POST /twilio/voice/inbound/identify` → identifies callbacks from an alternate number
  - `POST /twilio/voice/answered` → outbound-call-picked-up handler
  - `POST /twilio/voice/status` → call lifecycle events
  - `POST /twilio/sms/inbound` → SMS replies from contacts
  - `POST /twilio/sms/status` → SMS delivery events
- WebSocket:
  - `WS /twilio/media-stream/:attemptId` → Twilio Media Streams ingress,
    bridges to OpenAI Realtime
  - `WS /twilio/orchestrator-stream/:conversationId` → operator phone ingress

### `server/agents/` — agent registry

- `index.ts` — registry: `getAgent(name): AgentDef`
- `orchestrator.ts` — talks to the user (web/inbound phone). The web agent uses
  `propose_task` to pre-fill a draft. The phone agent uses `create_task` only
  after reading back the complete plan and receiving explicit confirmation.
  Both also use `list_targets`, `get_task_status`, and `cancel_task`.
- `outreach.ts` — talks to a target (person or business). System prompt
  is **built from a playbook** (see `server/playbooks/`). Tools come
  from `playbook.tools` declaration.

Agents are personas with prompts and tool ACLs. They do NOT contain
domain logic — that lives in playbooks.

### `server/playbooks/` — task-kind handlers (extension point)

- `index.ts` — registry: `getPlaybook(kind): Playbook`
- `group_coordination.ts` — multi-target ask aggregation
- `doctor_appointment.ts` — single-business booking with IVR + credentials
- `automotive_service.ts` — multi-shop quote comparison or bounded single-shop booking

A `Playbook` is a value:

```typescript
interface Playbook {
  kind: TaskKind;
  paramsSchema: ZodSchema;            // validates Task.params
  targetParamsSchema: ZodSchema;       // validates TaskTarget.playbookParams
  defaultTimeoutMs: number;
  buildOutreachPrompt(ctx: PlaybookCtx): string;
  tools: ToolName[];                   // which tools the outreach agent can call
  responseSchema: ZodSchema;           // validates Response.payload
  summarize(task, targets, responses, user): Promise<{summary, structured}>;
}
```

Adding a new task kind = one new file in this folder. Runtime modules
(TaskWorker, Dispatcher, Notifier) discover it via the registry.

### `server/tools/` — tool registry (extension point)

- `index.ts` — registry: `getTool(name): ToolDef`
- Per-tool files: `record_response.ts`, `mark_unavailable.ts`,
  `send_dtmf.ts` (IVR), `end_call.ts`, `propose_task.ts`,
  `create_task.ts`, `list_targets.ts`, `get_task_status.ts`, and
  `cancel_task.ts`

Each tool exports `{ name, schema, execute(args, ctx) }`. Agents
declare which tools they're allowed to use. Adding a new tool = one
file; available immediately to any agent that lists it.

### `server/targets/` — target type handlers

- `person.ts` — call/SMS/voicemail logic for person targets
- `business.ts` — call logic + IVR navigation for business targets

Behavioral differences between person vs. business outreach (e.g., SMS
fallback applies to person targets only, IVR DTMF tools apply to
business targets only) live here.

### `server/credentials/` — vault

- `repo.ts` — read/write UserCredentials
- `redact.ts` — utility to redact credential values for logging

v1 stores plain. v2 wraps with field-level encryption (e.g., libsodium
sealed boxes per field). The `repo.ts` interface stays the same.

### `server/memory/` — memory interface (no-op v1)

- `index.ts` — `getRelevantContext(user, situation): Promise<MemoryItem[]>`
- v1 implementation returns `[]`
- v2: Postgres + pgvector or a dedicated vector store; embeddings of `Turn.text` keyed
  by user, retrieved by similarity to the current situation

### `server/realtime/` — OpenAI Realtime integration

- `RealtimeSession` — wraps the OpenAI Realtime WebSocket; exposes typed
  events (`tool_call`, `transcript_delta`, `session_ended`, etc.)
- `MediaBridge` — pumps audio between Twilio (g711_ulaw, 8kHz) and OpenAI
  (pcm16, 24kHz). Format conversion both directions.
- Per-session lifecycle: `created → connected → speaking → tool_call → ended`

Note: the **browser-facing Orchestrator** uses OpenAI Realtime's WebRTC
mode and bypasses MediaBridge entirely — the browser talks directly to
OpenAI. MediaBridge is *only* in the loop when Twilio is involved.

### `server/voice/` — experimentation sandbox

The voice sandbox compares voice-agent architecture decisions across CLI and
web entrypoints. It is decision-oriented rather than product-flow-oriented:
each experiment should name the decision being made, the candidate arms, the
scenario, the trusted metrics, and the production-transfer caveat.

Core concepts:

- `VoiceBrain` — common runtime interface used by comparable experiment arms.
- `ArmConfig` — one candidate configuration, such as S2S, cascaded,
  browser-WebRTC, or vendor end-to-end.
- `ScenarioManifest` — fixture, persona, rubric, and primary metric context.
- `ExperimentManifest` — selected mode, arms, scenarios, and matrix.
- Metrics and traces — normalized events used to derive latency, barge-in,
  tool-use, quality, and reliability metrics.

Current executable modes focus on replay and server-side arms. Planned modules
include a decision catalog, trace timeline, browser WebRTC measurement, topology
templates, failure injection, compliance checks, and decision-grade reports. See
`docs/09-sandbox-design-plan.md`, `docs/10-sandbox-implementation-plan.md`, and
`docs/11-decision-teaching-module.md`.

### `server/orchestration/` — the runtime (kind-aware via playbook lookup)

- **`TaskWorker`** — long-running loop. Picks up `PENDING` tasks; for
  each task looks up `playbook = getPlaybook(task.kind)` and walks the
  state machine. Hands off to Dispatcher.
- **`OutreachDispatcher`** — given a TaskTarget, looks up playbook +
  target type handler, decides next action (call now, leave voicemail,
  send SMS, wait for callback, retry, give up). For business targets,
  skips voicemail/SMS (calls only).
- **`CallbackRouter`** — when an inbound call hits Twilio, looks up:
  which target by phone, which open TaskTarget, what playbook context
  to restore in the new outreach session.
- **`ScheduleQueue`** — in-process scheduler keyed by TaskTarget for retries.
  v2 → BullMQ + Redis.
- **`Notifier`** — after TaskWorker writes the playbook summary and emits a
  terminal event, calls and SMSes the user with the result.
- **`EventBus`** — Node `EventEmitter`. Decouples modules.

### `server/db/` — Prisma client + repositories

- `schema.prisma` — see [03-data-model.md](./03-data-model.md)
- Focused repositories for credentials plus Prisma access in orchestration and API modules

### `server/state/` — pure state-machine functions

- `task.ts` — Task transitions
- `taskTarget.ts` — TaskTarget transitions
- `attempt.ts` — CallAttempt transitions

Each exports a pure `next*Status(current, event)` function returning the new
state. No DB writes — the caller persists.

### `server/integrations/` — external service clients

- `twilio.ts` — wrapper around Twilio SDK (place call, send SMS, generate TwiML)
- `openai.ts` — REST helper for ephemeral browser Realtime sessions

## Repo layout

```
voice_agent/
├── package.json                 # npm workspaces root
├── tsconfig.base.json
├── .gitignore
├── .env.example
├── Dockerfile                    # Fly server image
├── fly.toml                      # Fly runtime and release migration
├── apps/
│   ├── web/                     # Vite + React frontend (Vercel-deployable)
│   │   ├── src/
│   │   │   ├── api/             # typed REST + SSE client
│   │   │   ├── components/
│   │   │   ├── pages/
│   │   │   └── main.tsx
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   └── package.json
│   └── server/                  # Fastify backend (Fly.io / Railway / Render)
│       ├── src/
│       │   ├── agents/          # registry: orchestrator, outreach, voicemail
│       │   ├── api/             # Fastify routes (REST, SSE, webhooks, WS)
│       │   ├── credentials/     # vault repo
│       │   ├── db/              # Prisma client + repos
│       │   ├── integrations/    # twilio, openai
│       │   ├── memory/          # interface (no-op v1)
│       │   ├── orchestration/   # TaskWorker, Dispatcher, Router, Queue, Notifier, EventBus
│       │   ├── playbooks/       # registry: group_coordination, doctor_appointment, automotive_service
│       │   ├── realtime/        # RealtimeSession, MediaBridge
│       │   ├── state/           # pure state machines
│       │   ├── targets/         # person.ts, business.ts handlers
│       │   ├── tools/           # registry: per-tool files
│       │   ├── config.ts        # env loading
│       │   ├── seed.ts          # seeds the single User
│       │   └── index.ts         # boots Fastify + workers
│       ├── prisma/
│       │   └── schema.prisma
│       └── package.json
└── docs/                        # this folder
```

## Hosting plan (v1 → production)

| Concern | v1 (localhost) | Production |
|---|---|---|
| Frontend (`apps/web`) | `vite dev` on `:5173` | Vercel (static SPA) |
| Backend (`apps/server`) | `tsx watch` on `:3000` + ngrok | Fly.io / Railway / Render (always-on Node container) |
| Database | Neon Postgres dev branch or local Postgres | Neon Postgres |
| Secrets | `.env` (gitignored) | Hosting platform secrets |
| Twilio webhooks | ngrok URL → `:3000` | Backend hostname |

Vercel cannot host this backend because:
- Twilio Media Streams require a long-lived inbound WebSocket, which does not
  fit the Vercel Functions runtime
- The TaskWorker / ScheduleQueue must run continuously
- OpenAI Realtime sessions are long-lived WS connections

The web app must be configured at build time with `VITE_API_BASE_URL`
pointing at the backend host.

## Local dev topology

```
   ┌─────────────────┐                ┌─────────────────────┐
   │  Browser        │                │  Twilio Cloud       │
   │  localhost:5173 │                │                     │
   └────┬────────────┘                │  Number: +1...      │
        │                             │  Webhooks → ngrok   │
        │  Vite dev proxy             └─────────┬───────────┘
        ▼                                        │
   ┌─────────────────┐                           │  HTTPS + WSS
   │  Server         │ ◀─────────────────────────┘
   │  localhost:3000 │  (via ngrok tunnel)
   │                 │
   │  Fastify        │  ──────────────────────▶ ┌────────────────┐
   │  Prisma + PG    │                          │ OpenAI API     │
   │  TaskWorker     │  ──────────────────────▶ │ (Realtime WS + │
   │  Dispatcher     │                          │  REST)         │
   │  CallbackRouter │                          └────────────────┘
   └────┬────────────┘
        │
        ▼
   Neon Postgres dev branch or local Postgres
```

## Why this shape

- **EventBus over direct module wiring** — Dispatcher writes "responded";
  TaskWorker subscribes and re-evaluates. Without it: tight coupling or
  wasteful polling.
- **MediaBridge symmetry** — same code handles outbound and inbound Twilio
  audio; only the agent prompt and the call direction differ.
- **In-memory ScheduleQueue with clean interface** — restart loses
  scheduled retries (acceptable for v1 localhost), but the v2 swap is
  internal-only.
- **DB-first writes** — every meaningful event is durable before fan-out.
  Crash recovery just resumes from DB state.
