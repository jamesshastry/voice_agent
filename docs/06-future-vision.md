# Future vision (v2+)

This document explains what the v1 architecture is *aiming at* so future
contributors (including future-you) understand what each abstraction is
FOR. Reference for "why is this seam here?"

## North star

A personal voice AI concierge.
The user describes a goal in plain language; the agent does the
real-world work — calling businesses, navigating IVRs, negotiating with
humans, filling forms, capturing outcomes — and reports back.

19pine's published task surface (capabilities the architecture should
eventually support):

### Get Money Back
- Subscription Cancellation
- Late Delivery Compensation
- Compensation & Refunds
- Negotiate Medical & Hospital Bills
- Dispute Parking Ticket
- Lower Your Bills
- Refund & Claim Recovery

### Travel Assistance
- Personal Travel Assistant
- Lost Baggage
- Rental Compensation & Refunds
- Hotel Compensation & Refunds
- Flight Compensation & Refunds

### General Assistance
- Personal Communication (i.e., this is the group_coordination v1 task)
- Complaint Filing
- AI Assistant for Business Operations
- Information and Availability Inquiries
- Appointment Booking (this is the doctor_appointment v1 task)

That's ~17 task kinds. v1 ships 2. Each new task kind is a new
**playbook** file (see below).

## Abstraction → future capability map

This table is the contract. Every abstraction in the v1 architecture
exists to enable a specific future capability. If a future capability
doesn't have an abstraction supporting it, that's a v1 gap to address now.

| Abstraction (in v1) | What it enables (in v∞) |
|---|---|
| `User` table + `userId` FK on every entity | Multi-user. Each user's contacts, tasks, credentials, conversations are isolated. v1 has one seeded user. |
| `Task.kind` (enum) + Playbook registry | Adding new task kinds (subscription cancel, parking ticket, etc.) is one playbook file. No edits to runtime. |
| `Target` polymorphism (`kind = person \| business`) | Same call/SMS/transcript machinery handles "call my friend Sarah" and "call Comcast retention." |
| `BusinessDirectory` (extra fields on Business targets) | IVR hints, hours, known wait times, tested scripts. Grows organically as the agent calls more businesses. |
| `UserCredentials` vault | Insurance member ID, account numbers, SSN-last-4. Required for most "Get Money Back" tasks. v2 encrypts; v1 stores plain. |
| `Conversation` + `Turn` tables (unified history) | Substrate for memory. Ask "what did the agent agree to last time it called Comcast?" and the answer is in there. |
| `Memory` interface (no-op v1, vector store v2+) | "Remember that I prefer flights over driving for >4hr trips." Personalization across tasks. |
| `Tools` registry (each tool = schema + executor module) | Agent capabilities grow as one-file additions: `send_email`, `book_calendar_slot`, `web_search`, `upload_evidence_photo`, etc. |
| `Channel` abstraction (web, voice, sms, ...) | Same agent brain over new transports: push notifications, mobile app, email-in, Slack, WhatsApp (when/if API allows). |
| `Agent` registry (Orchestrator, Outreach, ...) | Specialist agents per domain (MedicalAgent for clinical context, NegotiationAgent for retention departments). v1 has 2 agents. |
| `EventBus` | New reactions to existing events (e.g., on `task.completed`, log to billing tracker, send analytics). |
| Pure state machines | Adding a `Step` machine for multi-step tasks (call → wait for callback → confirm → file claim) is straightforward. |
| `ScheduleQueue` interface (in-mem v1, BullMQ v2) | "Remind me to follow up Tuesday." Generic scheduled action firing — same queue handles retries, timeouts, and reminders. |

## Roadmap (rough)

### v1 (now)
- 3 task kinds: `group_coordination`, `doctor_appointment`, `automotive_service`
- Single seeded user
- Plain-text credentials vault
- In-memory schedule queue
- No memory (interface only)
- Localhost + ngrok

### v1.5 (extend the validated playbook pattern)
- Add another task kind, probably
  `subscription_cancellation` (single business target, deeper playbook
  with retention-handling sub-states)
- Add `Step` state machine for multi-step tasks

### v2 (production-ready foundations)
- BullMQ + Redis for the schedule queue (restart-safe)
- Move Neon Postgres to a paid tier / production branch strategy as needed
- Field-level encryption on `UserCredentials`
- Multi-user with auth (NextAuth or similar)
- Real hosting (Fly.io / Railway)
- Memory v1: Postgres + pgvector or a dedicated vector store for episodic
  memory ("what did we discuss last time")

### v3 (scale capabilities)
- ~10 task kinds covering core 19pine surface
- Specialist agents per domain (medical, negotiation, travel)
- Document/photo upload as evidence
- Email-out integration (some tasks need email follow-up after a call)
- Calendar API integrations (Google, Microsoft)
- Cost-aware model routing (cheap models for simple parsing, expensive
  for complex calls)

### v4+ (the personal AI assistant)
- Vector store memory with consolidation
- Mobile app
- Push notifications
- Background "ambient" agent (notices things to do without explicit ask:
  flight delayed → automatically check refund eligibility, etc.)
- Action approval gates for high-stakes operations

## Anti-goals (things we explicitly DON'T want to grow into)

- A general-purpose chatbot. The agent's value is *taking real-world
  actions on the user's behalf*, not conversation.
- A call-center automation product. Adjacent but different — that's
  businesses calling people. We're the inverse.
- A CRM. Contacts and conversation history are scoped to *getting things
  done*, not relationship management.

## When to revisit this doc

- Before adding a new task kind: confirm the playbook registry pattern
  still fits, or update the contract.
- Before introducing a new abstraction not on the map above: explicitly
  add it here with the future capability it enables.
- Quarterly: check whether v1.5/v2/v3 priorities still match what users
  are actually asking for.
