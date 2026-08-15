# Data model

## Entity overview

| Entity | Purpose |
|---|---|
| `User` | The single seeded user (v1). Multi-user later — every other entity has `userId` FK. |
| `UserCredentials` | Vault: name, DOB, insurance provider, member ID, etc. Used by playbooks during business calls. Plain in v1; encrypted in v2. |
| `Target` | A callable entity. Polymorphic via `kind`: `"person"` (friend/family contact) or `"business"` (doctor's office, etc.). |
| `Task` | A user-initiated job. Has a `kind` (`"group_coordination"`, `"doctor_appointment"`, or `"automotive_service"`); behavior driven by playbook of that kind. |
| `TaskTarget` | Join: which Targets are part of which Task, with per-target playbook params and per-target status. |
| `CallAttempt` | One phone-call event. Multiple attempts per TaskTarget. |
| `Message` | One SMS event (in or out). Person targets only. |
| `Response` | Structured outcome captured from a target. Schema driven by playbook. |
| `Conversation` | Unified history container owned by a user. One per CallAttempt (or per inbound channel session). Substrate for memory. |
| `Turn` | One utterance within a Conversation. From `user` (the human on the other end), `agent` (us), or `system` (e.g., DTMF press, hold detected). |

Why `Response` is separate from `CallAttempt` / `Message` / `Turn`:
- A target may produce multiple responses (refines availability over time, doctor confirms slot then later cancels)
- Responses are *what we extracted*, normalized for consolidation
- `Conversation` + `Turn` are *what was said*, raw

Why `Conversation` is separate from `CallAttempt`:
- Inbound web chat (future) and voice calls both produce conversations — same shape
- Multiple CallAttempts to the same target can share a conversation thread or each be its own
- Memory queries operate on `Turn` granularity, not call granularity

## ER diagram

```
                     ┌─────────────┐
                     │    User     │ ◀───── single seed user (v1)
                     │             │
                     │ id          │
                     │ name        │
                     │ phoneE164   │ (used to call user back)
                     │ email       │
                     └──────┬──────┘
                            │
            ┌───────────────┼─────────────────────────────┐
            │               │                             │
            ▼ 1:1           ▼ 1:N                         ▼ 1:N
   ┌─────────────────┐ ┌─────────────┐         ┌─────────────────┐
   │ UserCredentials │ │   Target    │         │     Task        │
   │                 │ │             │         │                 │
   │ userId  (FK U)  │ │ id          │         │ id              │
   │ dob             │ │ userId (FK) │         │ userId (FK)     │
   │ insuranceProv   │ │ kind        │         │ kind            │
   │ insuranceMember │ │   "person"  │         │   "group_coord" │
   │ defaultReason…  │ │   "business"│         │   "doctor_appt" │
   │ {extra Json}    │ │ name        │         │ title           │
   └─────────────────┘ │ phoneE164   │         │ context         │
                       │ email?      │         │ params (Json)   │
                       │ ivrHints?   │         │ status          │
                       │ hours?      │         │ result… (Json)  │
                       │ notes?      │         │ timeoutAt       │
                       └──────┬──────┘         └────────┬────────┘
                              │                          │
                              │           ┌──────────────┘
                              │           │
                              │ N:1       │ 1:N
                              │           ▼
                              │   ┌────────────────────┐
                              ├──▶│   TaskTarget       │
                              │   │                     │
                              │   │ id                  │
                              │   │ taskId    (FK T)    │
                              │   │ targetId  (FK Tg)   │
                              │   │ playbookParams Json │ (per-target ask
                              │   │ status              │  or playbook data)
                              │   │ attemptCount        │
                              │   └─────────┬───────────┘
                              │             │
                ┌─────────────┼─────────────┼─────────────────┐
                │             │             │                 │
                ▼ 1:N         ▼ 1:N         ▼ 1:N             ▼ 1:N
       ┌─────────────────┐ ┌─────────────┐ ┌─────────┐ ┌──────────────┐
       │  CallAttempt    │ │   Message   │ │Response │ │ Conversation │
       │                  │ │  (SMS only) │ │         │ │              │
       │ id              │ │ id          │ │ id      │ │ id           │
       │ taskTargetId(FK)│ │ taskTargetId│ │ taskTgt │ │ taskTargetId │
       │ direction       │ │ direction   │ │ payload │ │ channel      │
       │ twilioCallSid   │ │ body        │ │ source  │ │ startedAt    │
       │ outcome         │ │ status      │ │ caphdAt │ │ endedAt      │
       │ startedAt       │ │ twilioMsgSid│ └─────────┘ └──────┬───────┘
       │ endedAt         │ └─────────────┘                    │ 1:N
       │ conversationId  │                                    ▼
       │  (FK Conv)      │                            ┌──────────────┐
       └─────────────────┘                            │     Turn     │
                                                      │              │
                                                      │ id           │
                                                      │ convId (FK)  │
                                                      │ role         │
                                                      │   "user"     │
                                                      │   "agent"    │
                                                      │   "system"   │
                                                      │ text         │
                                                      │ toolCall Json│
                                                      │ at           │
                                                      └──────────────┘
```

## Prisma schema

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// -----------------------------------------------------------------------
// User
// -----------------------------------------------------------------------

model User {
  id          String    @id @default(cuid())
  name        String
  phoneE164   String    @unique // used to call user back with task results
  email       String?
  createdAt   DateTime  @default(now())

  credentials UserCredentials?
  targets     Target[]
  tasks       Task[]
  conversations Conversation[]
}

model UserCredentials {
  id                  String   @id @default(cuid())
  userId              String   @unique
  dob                 String?  // ISO date
  insuranceProvider   String?
  insuranceMemberId   String?
  defaultReasonForVisit String?
  extra               Json?    // arbitrary key-value for future credential needs
  updatedAt           DateTime @updatedAt

  user                User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

// -----------------------------------------------------------------------
// Target — polymorphic Person OR Business
// -----------------------------------------------------------------------

model Target {
  id           String        @id @default(cuid())
  userId       String
  kind         TargetKind    // "person" | "business"
  name         String
  phoneE164    String
  email        String?       // person only
  ivrHints     String?       // business only ("press 2 for appointments")
  hours        String?       // business only (free text "M-F 8am-5pm")
  notes        String?       // free text, both kinds
  createdAt    DateTime      @default(now())

  user         User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  taskTargets  TaskTarget[]

  @@unique([userId, phoneE164])
}

enum TargetKind {
  person
  business
}

// -----------------------------------------------------------------------
// Task — polymorphic via kind, dispatches to playbook
// -----------------------------------------------------------------------

model Task {
  id               String         @id @default(cuid())
  userId           String
  kind             TaskKind       // playbook key
  title            String         // human label e.g. "Tahoe trip planning"
  context          String         // free-text event/situation description
  params           Json           // structured params, schema per kind (validated by playbook)
  status           TaskStatus     @default(PENDING)
  resultSummary    String?        // human-readable summary, prose
  resultStructured Json?          // structured result, schema per kind
  createdAt        DateTime       @default(now())
  startedAt        DateTime?
  completedAt      DateTime?
  timeoutAt        DateTime       // = createdAt + per-kind default

  user             User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  targets          TaskTarget[]
}

enum TaskKind {
  group_coordination
  doctor_appointment
  automotive_service
}

enum TaskStatus {
  PENDING
  RUNNING
  AWAITING_RESPONSES
  SUMMARIZING
  COMPLETED
  FAILED
  CANCELLED
}

// -----------------------------------------------------------------------
// TaskTarget — join with per-target playbook payload + state
// -----------------------------------------------------------------------

model TaskTarget {
  id              String              @id @default(cuid())
  taskId          String
  targetId        String
  playbookParams  Json                // shape varies by task.kind
                                      //   group_coordination: { ask: "Which weekends in June work?" }
                                      //   doctor_appointment: { reason, dateWindow, providerPref?, urgency }
                                      //   automotive_service: {}
  status          ParticipantStatus   @default(PENDING)
  attemptCount    Int                 @default(0)
  lastActionAt    DateTime?

  task            Task                @relation(fields: [taskId], references: [id], onDelete: Cascade)
  target          Target              @relation(fields: [targetId], references: [id])
  attempts        CallAttempt[]
  messages        Message[]
  responses       Response[]
  conversations   Conversation[]

  @@unique([taskId, targetId])
}

enum ParticipantStatus {
  PENDING
  CONTACTING
  RESPONDED
  UNREACHABLE
  OPTED_OUT
}

// -----------------------------------------------------------------------
// CallAttempt
// -----------------------------------------------------------------------

model CallAttempt {
  id             String       @id @default(cuid())
  taskTargetId   String
  direction      String       // "outbound" | "inbound"
  twilioCallSid  String?      @unique
  startedAt      DateTime     @default(now())
  endedAt        DateTime?
  outcome        CallOutcome  @default(IN_PROGRESS)
  conversationId String?

  taskTarget     TaskTarget   @relation(fields: [taskTargetId], references: [id], onDelete: Cascade)
  conversation   Conversation? @relation(fields: [conversationId], references: [id])
}

enum CallOutcome {
  IN_PROGRESS
  COMPLETED
  NO_ANSWER
  VOICEMAIL
  BUSY
  FAILED
  DECLINED
  CANCELLED
}

// -----------------------------------------------------------------------
// Message (SMS)
// -----------------------------------------------------------------------

model Message {
  id             String      @id @default(cuid())
  taskTargetId   String
  direction      String      // "outbound" | "inbound"
  body           String
  twilioMsgSid   String?     @unique
  status         String      // "queued" | "sent" | "delivered" | "failed" | "received"
  createdAt      DateTime    @default(now())

  taskTarget     TaskTarget  @relation(fields: [taskTargetId], references: [id], onDelete: Cascade)
}

// -----------------------------------------------------------------------
// Response — extracted, normalized outcome
// -----------------------------------------------------------------------

model Response {
  id             String      @id @default(cuid())
  taskTargetId   String
  payload        Json        // schema per task.kind, see playbook
  source         String      // "voice" | "sms"
  capturedAt     DateTime    @default(now())

  taskTarget     TaskTarget  @relation(fields: [taskTargetId], references: [id], onDelete: Cascade)
}

// -----------------------------------------------------------------------
// Conversation + Turn — unified history substrate (memory foundation)
// -----------------------------------------------------------------------

model Conversation {
  id             String        @id @default(cuid())
  userId         String?       // direct owner for operator sessions without a TaskTarget
  taskTargetId   String?       // nullable: web orchestrator chats have no taskTarget yet
  channel        String        // "voice_outbound" | "voice_inbound" | "web_realtime" | "sms"
  startedAt      DateTime      @default(now())
  endedAt        DateTime?

  user           User?         @relation(fields: [userId], references: [id], onDelete: Cascade)
  taskTarget     TaskTarget?   @relation(fields: [taskTargetId], references: [id], onDelete: SetNull)
  turns          Turn[]
  callAttempts   CallAttempt[]
}

model Turn {
  id              String       @id @default(cuid())
  conversationId  String
  role            String       // "user" | "agent" | "system"
  text            String?      // transcript text (or null if pure tool call)
  toolCall        Json?        // { name, args } when agent invokes a tool
  at              DateTime     @default(now())

  conversation    Conversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)
}
```

## Field notes

- **`User.phoneE164`** — required because the Notifier calls the user
  back. v1: one user, one number, hardcoded via env seed.
- **`UserCredentials.extra`** — escape hatch for future credential needs
  (e.g., a frequent-flier number for a flight-refund task) without
  schema migration. Validated by the relevant playbook.
- **`Target.kind`** — discriminator. Person targets ignore `ivrHints`
  and `hours`; business targets ignore `email`. Validated at the API
  layer via Zod, not at the DB.
- **`Target.phoneE164`** — always E.164 (`+15551234567`). CallbackRouter
  does exact-match lookup on inbound `From`.
- **`Task.params`** — typed via TypeScript discriminated union keyed off
  `kind`. Per-kind shape:
  - `group_coordination`: `{ }` (event-level params live in `context`;
    per-target asks live on TaskTarget.playbookParams)
  - `doctor_appointment`: `{ reasonForVisit, dateWindow: {start, end},
    timeOfDay?: "morning"|"afternoon", providerPreference?, urgency:
    "routine"|"soon"|"urgent" }`
  - `automotive_service`: `{ mode, vehicle, serviceRequest, symptoms?,
    drivability, dateWindow, timeOfDay, transportationNeed,
    maxDiagnosticFeeUsd }`
- **`Task.timeoutAt`** — explicit (not derived) so the queue can be
  rebuilt from DB on restart. Default is per-kind: 24h for
  group_coordination, 4h for doctor_appointment and automotive_service
  (business hours window).
- **`TaskTarget.playbookParams`** — payload schema also per-kind:
  - `group_coordination`: `{ ask: string }`
  - `doctor_appointment`: `{}` (the params are on Task, not per-target,
    since there's only one target)
  - `automotive_service`: `{}` (vehicle and authority parameters live on Task)
- **`Response.payload`** — schema per `task.kind`:
  - `group_coordination`: `{ availableDates: string[], blocked: string[],
    notes: string, confidence: "high"|"medium"|"low" }`
  - `doctor_appointment`: `{ booked: bool, slot?: ISOdatetime,
    confirmationNumber?: string, providerName?: string,
    failureReason?: string, recommendedFollowUp?: string }`
  - `automotive_service`: `{ outcome, estimate?, appointment?,
    earliestAvailability?, approvalRequired, approvalReason?, notes? }`
- **`Conversation.taskTargetId`** — nullable on purpose. Web Orchestrator
  conversations (the user dictating a task to the browser-side agent)
  have no TaskTarget — they're pre-task. Voice outreach and SMS threads attach
  to the relevant TaskTarget.
- **`Turn.role = "system"`** — for non-utterance events worth logging in
  the conversation timeline, principally agent tool calls such as
  `send_dtmf`, `record_response`, and `propose_task`. Visible to memory
  queries and dashboard UI.

## Migration policy

- `prisma migrate dev` for schema changes during dev
- Reset is fine in v1 — there's no production data
- Use `prisma migrate deploy` against Neon in deploy/CI
- `User` table is single-row in v1 (seeded at first boot from env vars).
  When v2 adds auth, no schema change needed — only the seed becomes a
  signup flow.
