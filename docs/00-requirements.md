# Requirements

## Vision

A personal voice AI concierge built on the OpenAI Realtime API. The user
describes a goal; the agent does the real-world work — calling businesses,
coordinating with people, navigating phone trees, capturing outcomes.
North-star reference: 19pine.ai (subscription cancellations, refund
recovery, appointment booking, complaint filing, travel compensation,
etc.). v1 ships a small slice; the architecture supports growing into
the full surface area.

The agent is **asynchronous and multi-channel**: tasks can take hours,
involve multiple call/SMS round-trips with third parties, and report
back when complete.

## v1 scope — three task kinds, one shared runtime

**Task kind 1: `group_coordination`** — multi-target, per-person ask.

The user creates a task in the web UI by:

1. Entering an event description (e.g., "Tahoe weekend trip in June, 3
   days")
2. Selecting **person targets** from the address book (or adding new ones)
3. Specifying a free-text **ask** for each person (e.g., for Sarah:
   "Which weekends in June work?"; for Mike: "Confirm he can drive up
   Friday after 5pm"; for Alex: "Get her preference between Tahoe vs
   Yosemite")

The agent calls each person, conducts a tailored conversation, captures
a structured response, and consolidates into a per-person report card +
recommendation.

**Task kind 2: `doctor_appointment`** — single-target business call with
domain playbook.

The user creates a task in the web UI by:

1. Picking a **business target** from the business directory (or adding
   new — name, phone, optional IVR hints)
2. Filling structured fields: reason for visit, preferred date window,
   preferred time of day, any specific provider, urgency
3. Confirming relevant credentials are on file: name, DOB, insurance
   provider + member ID

The agent calls the office, **navigates the IVR** (presses keypad digits
when prompted), waits on hold, talks to a human scheduler, provides
credentials, and books the appointment. Reports back with confirmed
date/time + confirmation number, or escalation reasons if not booked.

**Task kind 3: `automotive_service`** — selected-business quote collection
or a single-shop service booking.

The user supplies vehicle details, the requested repair or diagnosis, a date
window, transportation preference, and a maximum diagnostic fee. Quote mode
calls at least two businesses and captures comparable estimate ranges,
itemization, warranty, validity, and availability. Booking mode calls one shop
and may accept a diagnostic fee only within the user's cap.

The agent never authorizes repair work, parts, teardown, payment, towing,
storage, or rental charges. Any such request is returned to the user as an
explicit approval-required outcome.

The original two tasks exercise both shapes of the system: multi-target with
light playbook (group coordination) and single-target with deep playbook
(doctor appointment). Automotive service extends both shapes through
multi-business quote collection and bounded single-shop booking. Adding new
task kinds later (subscription cancellation, parking ticket dispute, etc.) is
one playbook file each.

## User experience

- **Web app (UI-first)** — primary interface. Task creation flow: pick
  task kind → fill the form for that kind (group coordination, doctor
  appointment, or automotive service) → submit.
- **Voice pre-fill (optional)** — user can talk to the agent via browser
  mic to dictate the task; the agent infers task kind, picks
  targets/business, fills structured fields, and pre-populates the form
  for the user to review and edit before submitting.
- **Inbound phone call to the agent** — alternate ingress. User can call
  the Twilio number to dictate a task or check status.
- **Address book** — persistent person contacts.
- **Business directory** — persistent business entries (name, phone,
  optional IVR hints, hours, notes from prior calls).
- **Credentials vault** — single-user profile fields used during business
  calls (name, DOB, insurance provider + member ID, etc.). Encrypted at
  rest in v2; plain in dev.
- **Live dashboard** — per-call status updates streamed via SSE.
- **Notify-back** — when a task is done, agent calls the user (or sends
  SMS) with the outcome.

## Agent capabilities (v1)

| Capability | Channel | Notes |
|---|---|---|
| Voice pre-fill task creation | Web app (WebRTC) | Realtime API, "Orchestrator" persona; infers task kind + pre-fills form, never finalizes |
| Inbound phone task creation / status check | Twilio + Realtime | Same Orchestrator persona |
| Outbound voice call (person target) | Twilio + Realtime | "Outreach" persona; prompt built from event + that person's ask |
| Outbound voice call (business target) | Twilio + Realtime | "Outreach" persona; prompt built from playbook + business + user credentials |
| IVR navigation (DTMF tones) | Twilio + Realtime + tool | Agent uses `send_dtmf` tool to press keypad digits when prompted |
| Hold handling | Twilio + Realtime VAD | Server VAD ensures agent stays silent during hold music |
| SMS fallback (person targets only) | Twilio Programmable Messaging | Triggered when voice doesn't pick up; not used for business calls |
| Voicemail (person targets only) | Twilio `<Say>` | Per-task message generated by the playbook |
| Inbound callback | Twilio + Realtime | Restored context from prior outreach |
| Inbound SMS reply | Twilio + GPT-4 (non-realtime) | Extract structured response from text given the ask |
| Consolidated summary | OpenAI GPT-4 + Notifier | Per-task-kind output schema. Voice call back to user, or SMS. |

## Tech stack

| Layer | Choice |
|---|---|
| Voice model | OpenAI `gpt-realtime` (speech-to-speech) |
| Backend | Node.js + TypeScript, Fastify |
| Frontend | Vite + React + TypeScript |
| Database | Neon Postgres via Prisma; local Postgres for offline dev |
| Telephony | Twilio (Voice + Media Streams + SMS) |
| Hosting (v1) | Localhost + ngrok for Twilio webhooks |
| Job queue (v1) | In-process scheduler; v2 → BullMQ + Redis |
| Realtime push to UI | Server-Sent Events (SSE) |

## Non-goals (v1)

- Multi-user / auth — single seeded user, no signup/login
- Production deployment (will run locally)
- Audio recording (transcript-only — see [01-decisions.md](./01-decisions.md))
- Browser automation tasks
- Task kinds beyond `group_coordination`, `doctor_appointment`, and `automotive_service`
  (subscription cancellation, parking ticket, flight refund, etc. — see
  [06-future-vision.md](./06-future-vision.md))
- Mobile apps
- Dynamic contact import (Google Contacts, etc.) — manual entry only
- Real memory (vector store, embeddings) — interface only, no-op impl
- Encrypted credentials vault — plain storage in v1, encrypt in v2
- Document/photo upload as evidence (relevant for refund-style tasks) — v2

## "v1 done" criteria

Robust v1 — not just happy path. Specifically:

**For group_coordination:**
- Voicemail and SMS fallback work when contacts don't pick up
- Callbacks (contact rings Twilio number back) routed to correct task
- Retries with backoff
- Consolidated summary delivered to user

**For doctor_appointment:**
- Agent can navigate at least a simple 1-level IVR (one DTMF press)
- Agent waits gracefully on hold without hanging up
- Agent provides credentials when asked
- Successfully books an appointment OR reports clear failure reason
- Outcome (date/time/confirmation #) captured back to user

**For automotive_service:**
- Quote collection requires at least two selected business targets
- Estimates distinguish firm, range, preliminary, and inspection-required responses
- Booking respects the date window and diagnostic-fee cap
- Repair, parts, payment, teardown, towing, storage, and rental authorization are prohibited
- Shop-by-shop details and approval-required outcomes are visible on the task

**Cross-cutting:**
- Per-target state survives server restarts (DB-backed)
- Live dashboard accurately reflects state
- All task kinds use the same playbook registry (proves the abstraction)

The in-process scheduler is the one piece that does *not* survive restart;
that's deliberate v2 work.
