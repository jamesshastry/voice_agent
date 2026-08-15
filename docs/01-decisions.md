# Design decisions

Record of locked-in choices and the reasoning. Revisit when assumptions change.

## Decision matrix

| # | Question | Decision | Rationale |
|---|----------|----------|-----------|
| 1 | Per-contact retry policy | 3 attempts, 2h backoff; voicemail + SMS after 1st miss | Matches normal human follow-up cadence; doesn't feel spammy; gives contacts SMS as an escape hatch from voice |
| 2 | Task timeout | 24 hours, then summarize with partial data | Covers typical "ask in evening, want answer by morning" use; configurable per task later |
| 3 | Call recording | Transcript only, no audio | Realtime gives transcripts for free; recording audio triggers two-party consent law in CA + several other states |
| 4 | Voicemail script | Per-task playbook text rendered with Twilio `<Say>` | Keeps voicemail delivery reliable without hosting generated audio. The same task-aware script is used on each attempt. |
| 5 | Voice persona | `marin` | Friendly, neutral. Trivial to swap. |
| 6 | Concurrency | Parallel calls, no cap | v1 contact lists are small (≤5). When this grows, add a semaphore (max N concurrent Realtime sessions); v2 problem. |
| 7 | Task creation entry point | UI form is primary; voice can pre-fill | Form is unambiguous and easy to edit; voice agent disambiguating names is failure-prone. Voice augments rather than replaces. |
| 8 | Address book | Persistent, managed via dedicated People and Businesses screens | Tasks pick saved contacts from the book. Avoids re-typing for repeat groups and keeps edits in one predictable place. |
| 9 | Per-participant ask | Free text, one ask per participant | Maximally flexible; agent interprets naturally. Structured templates (yes/no, date-pick) are a v2 ergonomics win, not needed yet. |
| 10 | WhatsApp | Not in v1 | Investigated and rejected: WhatsApp Business API is 1:1 only (no group posting), unofficial libraries violate ToS. SMS is the messaging fallback. |
| 11 | v1 task kinds | `group_coordination` + `doctor_appointment` + `automotive_service` | The original two kinds exercise multi-target and deep single-target playbooks. Automotive service extends the registry with multi-business quote comparison, bounded booking, and explicit approval limits. |
| 12 | Polymorphic Task via `kind` + playbook registry | One `kind` field; each kind has its own playbook module | New task kinds = one new playbook file. No edits to TaskWorker / Dispatcher / Notifier. |
| 13 | `Target` polymorphism (Person OR Business) | Single `Target` table with discriminated `kind` | All task types use the same Target abstraction. Person has phone+email; Business adds phone, hours, IVR hints, notes. |
| 14 | User model | Single seeded user, every table has `userId` FK | Multi-user becomes a config flag, not a schema migration. |
| 15 | Credentials vault | Plain in v1; encrypted in v2 | Doctor calls need DOB, insurance ID, etc. v1 stores plain in Postgres for the single-user dev app. v2 adds field-level encryption. |
| 16 | Memory | Interface in v1, no-op impl | `getRelevantContext(user, situation)` returns `[]` for now. v2 plugs in vector store / episodic memory without touching agents. |
| 17 | IVR navigation | DTMF tool on outreach agent | Agent calls `send_dtmf("2")` when it hears "press 2 for appointments". The MediaBridge sends in-band DTMF audio so the live AI conversation is not disconnected. |
| 18 | Conversation persistence | Unified `Conversation` + `Turn` tables across all channels | Voice transcripts, SMS threads, web chat all write turns to one table keyed off Conversation. Substrate for future memory. |

## Notes

### On transcript-only (decision 3)

The Realtime API emits `conversation.item.input_audio_transcription.completed`
for each user turn and `response.audio_transcript.done` for each agent turn.
Captured together, you get a verbatim record without ever storing audio.
Operationally this is also nicer — text is searchable, diffable, and ~100x
smaller than audio.

If audio recording is needed later (e.g., for QA), revisit consent compliance
and add a separate `Recording` table. Don't bolt it onto `CallAttempt`.

### On 2-hour retry backoff (decision 1)

Most missed calls today get returned within 90 minutes if the recipient
noticed. By 2 hours we've given them a chance to call back voluntarily
(better UX) before pestering them again. Shorter backoffs feel aggressive;
longer ones risk missing the response window.

### On voice persona (decision 5)

OpenAI Realtime currently offers: `alloy`, `echo`, `shimmer`, `sage`,
`verse`, `marin`, `cedar`. `marin` tested well for assistant scenarios.
Both Orchestrator and Outreach personas use the same voice for v1
consistency (same brand identity across channels).

### On concurrency cap (decision 6)

A semaphore around outbound call placement is a 10-line addition. Skipped
for v1 because:
- Contact lists are small (≤5 typical)
- OpenAI Realtime tier limits are higher than this
- Twilio rate limits aren't binding at this volume

When task lists grow past ~10 contacts or we add automated re-attempts,
introduce a semaphore in `OutreachDispatcher`.

### On voice pre-fill (decision 7)

The Orchestrator agent's job is *advisory*, not authoritative. It calls a
tool `propose_task(...)` (not `create_task`) which fills the form on the
client. The user reviews/edits, then submits via the form's standard POST
to the API. This sidesteps the worst voice-agent failure mode: hallucinating
a wrong phone number or misheard name and silently kicking off real calls.

### On free-text ask (decision 9)

The outreach agent's system prompt is built from `event_context +
participant.ask`. The agent calls `record_response` with a free-form JSON
payload — no schema enforcement at the model layer. Schema correctness is
the consolidator's problem (it sees all responses and normalizes for the
summary). Trade-off: less rigid, more model work at consolidation time.

### On no-WhatsApp (decision 10)

Investigated thoroughly. The WhatsApp Business API does not support posting
into existing user-owned group chats — only 1:1 conversations after explicit
opt-in or via approved templates. Unofficial libraries (whatsapp-web.js,
Baileys) violate ToS and put your personal WhatsApp number at ban risk.
For a coordination task where the natural UX is "post in our existing
group," neither path delivers. SMS is the v1 messaging fallback.

## Decisions deferred to v2

- **Persistent job queue** — in-process `setTimeout` map for v1, swap to
  BullMQ + Redis when restart-safety matters
- **Multi-user / auth** — single-user only for v1
- **Production hosting** — localhost + ngrok for v1
- **Audio recording** — transcript only for v1
- **Browser automation tools** — not in v1 task surface
- **Contact import (Google Contacts, etc.)** — manual CRUD only for v1
