# Flows

Sequence diagrams for the load-bearing interactions.

## A. Task creation (web app, voice)

```
You          Browser     Server      Orchestrator    DB        TaskWorker
 │             │           │           Agent          │           │
 │  click 🎙   │           │             │            │           │
 ├────────────▶│           │             │            │           │
 │             │ POST /sessions/orchestrator          │           │
 │             ├──────────▶│             │            │           │
 │             │           │   mint ephemeral token   │           │
 │             │◀──────────┤             │            │           │
 │             │  WebRTC + tools metadata             │           │
 │             ├──────────────────────▶  │            │           │
 │             │                         │            │           │
 │  "Plan Tahoe weekend with Sarah,      │            │           │
 │   Mike, Alex sometime in June"        │            │           │
 ├────────audio stream──────────────────▶│            │           │
 │             │                         │            │           │
 │             │                         │ tool: list_contacts    │
 │             │                         ├───────────▶│           │
 │             │                         │◀───────────┤           │
 │             │                         │  [Sarah, Mike, Alex]   │
 │             │                         │            │           │
 │             │  "Got it — Tahoe trip with 3 people, sometime    │
 │             │   in June. I'll fill that in."        │           │
 │◀────────audio stream──────────────────┤            │           │
 │             │                         │            │           │
 │             │                         │ tool: propose_task(...)│
 │             │                         ├───────────▶│           │
 │             │                         │            │ validate  │
 │             │                         │◀───────────┤           │
 │             │                         │  form data │           │
 │             │                         │            │           │
 │             │  form prefilled         │            │           │
 │             │◀────────────────────────┤            │           │
 │ review/edit  │                         │            │           │
 │ + submit form│                         │            │           │
 ├────────────▶ │ POST /api/tasks          │            │           │
 │             ├─────────────────────────▶│            │ INSERT    │
 │             │◀─────────────────────────┤            │ {taskId}  │
 │             │  SSE: task created       │            │           │
 │             │◀────────────────────────────────────────────┐     │
 │             │                                             │     │
 │             │                                       poll PENDING tasks
 │             │                                             ◀─────┤
 │             │                                                   │
 │             │                                            (continues in flow B)
```

Notes:
- Browser uses OpenAI Realtime's **WebRTC** mode → direct browser-to-OpenAI
  audio, bypassing the MediaBridge entirely. Server only mints the token
  and provides tool definitions.
- Tool calls (`list_contacts`, `propose_task`) are routed through the server
  via the OpenAI tools spec — agent decides to call, OpenAI tells server,
- server validates and returns proposed form data. The user still submits the
  final task through the normal form/API path.

## B. Outbound call → response capture

```
TaskWorker   Dispatcher   Twilio API   Sarah's    /twilio/    MediaBridge   OpenAI       DB
                                       phone     voice/answered             Realtime
    │           │             │           │          │           │            │           │
    │ next      │             │           │          │           │            │           │
    │ pending   │             │           │          │           │            │           │
    │ participant           │           │          │           │            │           │
    ├──────────▶│             │           │          │           │            │           │
    │           │ create CallAttempt                                                       │
    │           ├──────────────────────────────────────────────────────────────────────▶  │
    │           │             │           │          │           │            │           │
    │           │ POST /Calls (To, From, StatusCallback, Url=/twilio/voice/answered)      │
    │           ├────────────▶│           │          │           │            │           │
    │           │             │   ring    │          │           │            │           │
    │           │             ├──────────▶│          │           │            │           │
    │           │             │           │ pickup   │           │            │           │
    │           │             │◀──────────┤          │           │            │           │
    │           │             │ POST /twilio/voice/answered?attemptId=...                 │
    │           │             ├─────────────────────▶│           │            │           │
    │           │             │ TwiML: <Connect><Stream url=ws://.../:attemptId/>         │
    │           │             │◀─────────────────────┤           │            │           │
    │           │             │           │          │           │            │           │
    │           │             │  open WS to MediaBridge                       │           │
    │           │             ├──────────────────────────────────▶            │           │
    │           │             │           │          │           │ load attempt          │
    │           │             │           │          │           ├───────────────────────▶│
    │           │             │           │          │           │◀──────────────────────┤
    │           │             │           │          │           │ build Outreach prompt  │
    │           │             │           │          │           │ (you = Sarah, ask for  │
    │           │             │           │          │           │  June weekends, ...)   │
    │           │             │           │          │           │ open Realtime session  │
    │           │             │           │          │           ├───────────▶│           │
    │           │             │           │          │           │            │           │
    │           │             │           │          │           │  bidirectional audio   │
    │           │             │           │ ◀══════════════════════════════════▶          │
    │           │             │           │          │           │            │           │
    │           │             │           │          │           │  tool: record_response │
    │           │             │           │          │           │  {available: [Jun14-16,│
    │           │             │           │          │           │   Jun28-30]}           │
    │           │             │           │          │           │◀───────────┤           │
    │           │             │           │          │           │ save Response          │
    │           │             │           │          │           ├───────────────────────▶│
    │           │             │           │          │           │ tool: end_call         │
    │           │             │           │          │           │◀───────────┤           │
    │           │             │           │          │           │ close Twilio stream    │
    │           │             │◀───────────────────────────────────           │           │
    │           │             │   POST /twilio/voice/status                   │           │
    │           │             ├─────────────────────▶│           │            │           │
    │           │             │           │          │ update CallAttempt outcome=COMPLETED│
    │           │             │           │          ├──────────────────────────────────▶ │
    │           │             │           │          │ Participant.status = RESPONDED    │
    │           │             │           │          ├──────────────────────────────────▶ │
    │           │             │           │          │           │            │           │
    │           │ EventBus.emit('participant.responded')                                  │
    │◀──────────┤             │           │          │           │            │           │
    │ (re-eval task: any pending? if no → SUMMARIZING)                                    │
```

## C. No-answer / voicemail / SMS fallback

```
Twilio           Dispatcher       ScheduleQueue       SMS         DB
status webhook
     │                │                  │              │           │
     │ AnsweredBy=machine_start          │              │           │
     ├───────────────▶│                  │              │           │
     │                │ update CallAttempt(outcome=VOICEMAIL)       │
     │                ├──────────────────────────────────────────▶  │
     │                │                  │              │           │
     │                │ POST /Calls with TwiML <Play>voicemail.mp3</Play>
     │                │     (pre-generated per-task)                │
     │                │ — leaves the message —                      │
     │                │                  │              │           │
     │                │ POST /Messages   │              │           │
     │                │  body: "Hi Sarah, James's assistant left a  │
     │                │   voicemail about Tahoe trip planning..."   │
     │                ├─────────────────────────────────▶            │
     │                │                                 │ INSERT Message
     │                │                                 ├──────────▶│
     │                │                  │              │           │
     │                │ schedule retry +2h │            │           │
     │                ├─────────────────▶│              │           │
     │                │ increment Participant.attemptCount          │
     │                ├──────────────────────────────────────────▶  │

(2 hours later)

ScheduleQueue   Dispatcher         (back to flow B)
     │ fire        │
     ├────────────▶│
     │             │ if attemptCount >= 3: Participant.status = UNREACHABLE
     │             │ else: place call again (flow B from top)
```

## D. Inbound callback (the load-bearing flow)

```
Sarah     Twilio       /twilio/voice/   CallbackRouter    DB         MediaBridge   OpenAI
 phone                  inbound                                                     Realtime
   │         │              │               │              │              │           │
   │ dials twilio#         │                                                          │
   ├────────▶│              │               │              │              │           │
   │         │ POST /twilio/voice/inbound?From=+1555...                              │
   │         ├─────────────▶│               │              │              │           │
   │         │              │ lookup contact by phone                                 │
   │         │              ├──────────────▶│              │              │           │
   │         │              │               │  query: any RUNNING task w/             │
   │         │              │               │  participant.contactId = X?             │
   │         │              │               ├─────────────▶│              │           │
   │         │              │               │◀─────────────┤              │           │
   │         │              │               │  task + last attempt                    │
   │         │              │               │ create new CallAttempt                  │
   │         │              │               │ direction=inbound                       │
   │         │              │               │ context = previous transcript + goal    │
   │         │              │               ├─────────────▶│              │           │
   │         │              │◀──────────────┤              │              │           │
   │         │              │ TwiML: <Connect><Stream url=ws://.../:attemptId/>       │
   │         │◀─────────────┤               │              │              │           │
   │         │              │               │              │              │           │
   │         │ open WS to MediaBridge with attemptId                                  │
   │         ├────────────────────────────────────────────▶│              │           │
   │         │              │               │              │ build prompt:│           │
   │         │              │              "Sarah is calling you back. Earlier you    │
   │         │              │              tried to ask her about June weekends for   │
   │         │              │              a Tahoe trip. Pick up from there."         │
   │         │              │               │              ├─────────────▶│           │
   │         │              │               │              │              │           │
   │         │              │               │              │ Realtime says: "Hi Sarah!│
   │         │              │               │              │  Thanks for calling back.│
   │         │              │               │              │  Quick question..."      │
   │         │ ◀═══════════════════════════════════════════════════════════════▶      │
   │ ◀═══════│              │               │              │              │           │
```

Edge cases the router must handle:
- **No matching task** — route to a generic "this number doesn't accept
  inbound calls outside an active task" TwiML
- **Multiple matching tasks** — pick the most recently active and inform
  the caller ("Are you calling about the Tahoe trip or the dinner planning?")
- **Contact not in DB** — voicemail prompt asking them to identify themselves

## E. Inbound SMS reply

```
Sarah's      /twilio/sms/      SMS Parser    OpenAI         DB         EventBus
 phone        inbound          (worker)      GPT-4
    │             │                 │            │            │            │
    │ "Free Jun 14-16 only"         │            │            │            │
    ├────────────▶│                 │            │            │            │
    │             │ POST /sms/inbound (From, Body)            │            │
    │             ├────────────────▶│            │            │            │
    │             │                 │ lookup most recent outbound          │
    │             │                 │ Message to this contact for context  │
    │             │                 ├──────────────────────▶  │            │
    │             │                 │◀──────────────────────  │            │
    │             │                 │  prior message body     │            │
    │             │                 │            │            │            │
    │             │                 │ extract structured response          │
    │             │                 │ given (question, reply)              │
    │             │                 ├───────────▶│            │            │
    │             │                 │◀───────────┤            │            │
    │             │                 │  { availableDates: [Jun14-16], ... } │
    │             │                 │            │            │            │
    │             │                 │ INSERT Message (inbound)             │
    │             │                 ├──────────────────────▶  │            │
    │             │                 │ INSERT Response (source=sms)         │
    │             │                 ├──────────────────────▶  │            │
    │             │                 │ Participant.status = RESPONDED       │
    │             │                 ├──────────────────────▶  │            │
    │             │                 │            │            │            │
    │             │                 │ emit('participant.responded')        │
    │             │                 ├──────────────────────────────────▶   │
```

## F. Task completion + notify-back

```
TaskWorker   GPT-4    DB        Notifier   Twilio    MediaBridge   You
    │          │       │           │          │          │           │
    │ all participants RESPONDED or UNREACHABLE                       │
    │ (or task.timeoutAt reached)                                     │
    │                                                                 │
    │ status = SUMMARIZING                                            │
    ├──────────────▶ │                                                │
    │                                                                 │
    │ summarize(prompt, all responses) → "Everyone's free Jun 14-16,  │
    │                                     suggest booking that wknd."  │
    ├─────────▶│                                                      │
    │◀─────────┤                                                      │
    │                                                                 │
    │ write resultSummary, status=COMPLETED                           │
    ├──────────────▶│                                                 │
    │                                                                 │
    │ if user is in web app (active SSE): push summary, done.         │
    │ else: trigger Notifier                                          │
    ├──────────────────▶│                                             │
    │                   │ POST /Calls (To=user phone, Url=...)        │
    │                   ├─────────▶│         │          │             │
    │                   │          │ ring you │          │             │
    │                   │          ├──────────────────────────────▶  │
    │                   │          │ pickup, audio bridge to Realtime │
    │                   │          │  "Hi James — quick update on Tahoe.
    │                   │          │   Everyone's free Jun 14-16. Want
    │                   │          │   me to book?"                    │
```
