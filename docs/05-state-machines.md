# State machines

All status transitions live in pure functions in `server/state/`. No
direct `entity.status = "x"` writes elsewhere.

## Task

```
                         ┌────────────┐
              ┌─────────▶│  PENDING   │
              │          └─────┬──────┘
              │                │ TaskWorker picks up
              │                ▼
              │          ┌────────────┐
              │          │  RUNNING   │
              │          └─────┬──────┘
              │                │ all participants dispatched
              │                ▼
              │          ┌─────────────────────┐    timeout (24h) or
              │          │ AWAITING_RESPONSES  │────all responded ──┐
   user       │          └─────┬───────────────┘                    │
   cancels    │                │                                    │
              │                │                                    │
              │                ▼                                    ▼
              │         ┌────────────┐                       ┌────────────┐
              │         │ CANCELLED  │                       │ SUMMARIZING│
              │         └────────────┘                       └─────┬──────┘
              │                                                    │
              │                                                    ▼
              │                                             ┌────────────┐
              │     fatal error from any phase ──────▶      │  COMPLETED │
              │                  │                           └────────────┘
              │                  ▼
              │            ┌────────────┐
              └────────────│   FAILED   │
                           └────────────┘
```

| From | To | Trigger |
|------|----|--------|
| `PENDING` | `RUNNING` | TaskWorker picks up the task |
| `PENDING` | `CANCELLED` | User cancels via tool/REST |
| `RUNNING` | `AWAITING_RESPONSES` | All participants dispatched (calls placed or queued) |
| `RUNNING` | `FAILED` | Fatal error (e.g., Twilio account down, OpenAI key invalid) |
| `RUNNING` | `CANCELLED` | User cancels |
| `AWAITING_RESPONSES` | `SUMMARIZING` | All participants `RESPONDED` or `UNREACHABLE`, OR `timeoutAt` reached |
| `AWAITING_RESPONSES` | `CANCELLED` | User cancels |
| `SUMMARIZING` | `COMPLETED` | Summary written to DB |
| `SUMMARIZING` | `FAILED` | Summarization call fails after retry |

Terminal states: `COMPLETED`, `FAILED`, `CANCELLED`. Once entered, no
further transitions.

## TaskParticipant

```
                           ┌────────────┐
                           │  PENDING   │
                           └─────┬──────┘
                                 │ Dispatcher picks them up
                                 ▼
              ┌────────────────────────────────┐
              │          CONTACTING            │
              │  (call attempts in-flight,     │
              │   SMS waiting, callback open)  │
              └──┬─────────────┬────────┬──────┘
                 │             │        │
   tool: record_response       │        │  user opts out via SMS
                 │   no answer after    │        │
                 │   3 attempts +       │        │
                 │   no SMS reply       │        │
                 ▼             ▼        ▼
           ┌───────────┐ ┌────────────┐ ┌───────────┐
           │ RESPONDED │ │ UNREACHABLE│ │ OPTED_OUT │
           └───────────┘ └────────────┘ └───────────┘
```

| From | To | Trigger |
|------|----|--------|
| `PENDING` | `CONTACTING` | Dispatcher starts first outreach attempt |
| `CONTACTING` | `RESPONDED` | Outreach agent calls `record_response` tool, OR SMS reply parsed successfully |
| `CONTACTING` | `UNREACHABLE` | 3 call attempts + at least 1 SMS sent + no reply within task timeout |
| `CONTACTING` | `OPTED_OUT` | Outreach agent calls `mark_unavailable` tool with explicit decline, OR SMS body matches opt-out keywords ("STOP", "no thanks", etc.) |

Terminal states: `RESPONDED`, `UNREACHABLE`, `OPTED_OUT`.

Note: `CONTACTING` is a "fat" state. The participant may have:
- An active outbound call
- A pending retry scheduled
- An open SMS thread (sent, awaiting reply)
- An open callback window (we expect them to ring back)

All of these are tracked via the `CallAttempt` and `Message` records, not
via sub-states on the participant. The participant is just "we're still
trying to reach them."

## CallAttempt

```
                       ┌──────────────┐
                       │ IN_PROGRESS  │
                       └──────┬───────┘
                              │
        ┌─────────┬───────────┼───────────┬──────────┬──────────┐
        ▼         ▼           ▼           ▼          ▼          ▼
   ┌─────────┐ ┌──────┐ ┌───────────┐ ┌───────┐ ┌─────────┐ ┌──────────┐
   │COMPLETED│ │ BUSY │ │ NO_ANSWER │ │VOICE- │ │ FAILED  │ │ DECLINED │
   │         │ │      │ │           │ │ MAIL  │ │         │ │          │
   └─────────┘ └──────┘ └───────────┘ └───────┘ └─────────┘ └──────────┘
```

| From | To | Trigger |
|------|----|--------|
| `IN_PROGRESS` | `COMPLETED` | Call ended with response captured (outreach agent ended the call) |
| `IN_PROGRESS` | `NO_ANSWER` | Twilio status webhook reports `no-answer` (rang out) |
| `IN_PROGRESS` | `VOICEMAIL` | Twilio AMD reports `AnsweredBy=machine_start` |
| `IN_PROGRESS` | `BUSY` | Twilio status webhook reports `busy` |
| `IN_PROGRESS` | `FAILED` | Twilio status webhook reports `failed`, or MediaBridge error |
| `IN_PROGRESS` | `DECLINED` | Outreach agent ended call after contact explicitly refused (or said "wrong number") |

All terminal. Each `CallAttempt` represents a single dial. Retries create
new `CallAttempt` rows.

## Why pure-function transitions

```typescript
// server/state/participant.ts
export type ParticipantStatus = 'PENDING' | 'CONTACTING' | 'RESPONDED' | 'UNREACHABLE' | 'OPTED_OUT';
export type ParticipantEvent =
  | { type: 'dispatcher_picked_up' }
  | { type: 'response_recorded' }
  | { type: 'sms_reply_parsed' }
  | { type: 'attempt_exhausted' }
  | { type: 'opted_out' };

export function nextParticipantStatus(
  current: ParticipantStatus,
  event: ParticipantEvent
): ParticipantStatus {
  // pure switch — no DB, no side effects
}
```

Benefits:
- **Testable** — unit tests cover all transitions exhaustively
- **Reasonable** — one place to look up "what can happen next"
- **Auditable** — illegal transitions throw with clear messages, not
  silent no-ops
- **DB-agnostic** — caller decides how/when to persist

Anti-pattern this avoids: `participant.status = 'RESPONDED'` scattered
across Dispatcher, MediaBridge, SMS Parser, and the Twilio webhook
handler. When the rules change ("only allow RESPONDED if at least one
attempt was logged"), you'd have to find all the writes.
