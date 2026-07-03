# MISSION: Build a Voice-Agent Experimentation Framework

## Status And Related Docs

This file is the original implementation prompt for the experimentation
framework. Keep it as detailed build context, but do not treat it as the only
source of truth.

Use these newer docs for the durable design and roadmap:

- `docs/09-sandbox-design-plan.md` — what the sandbox should become, including
  basic vs advanced decisions and target modules.
- `docs/10-sandbox-implementation-plan.md` — phased implementation plan and
  current gaps.
- `docs/11-decision-teaching-module.md` — teaching material for decision makers
  and developers.

Current implementation status, at a high level:

- Implemented foundation: shared backend for CLI/web experiments, `VoiceBrain`,
  server-side S2S/cascaded arms, replay mode, scenarios, run persistence, JSONL
  output, basic reports, and experiment web screens.
- Partially implemented: provider adapters, latency metrics, cost model,
  statistical summaries, and dashboard/reporting.
- Not yet fully implemented: true streaming provider coverage, browser WebRTC
  measurement, vendor end-to-end arms, failure injection, trace timeline,
  decision catalog, VAQI-style voice UX scoring, topology templates, compliance
  experiments, and teaching UI.

You are working inside `voice_agent/` — a TypeScript monorepo (npm workspaces:
`apps/server` = Fastify + Prisma/Postgres + OpenAI Realtime + Twilio; `apps/web` =
Vite/React). Read `docs/02-architecture.md` and `docs/01-decisions.md` in full
before writing any code.

Your job is NOT to add product features. It is to build a **reusable sandbox that
lets anyone systematically compare voice-agent architectural decisions** —
speech-to-speech vs cascaded, provider A vs B, one turn-taking setting vs another —
on latency, cost, and naturalness, with enough statistical rigor to make a call,
and produce a decision-grade report. It should generalize to any voice use case;
coaching is the worked example that seeded it, not the only thing it can measure.

## WHY THIS EXISTS (the motivating example)

The concrete decision that seeded this sandbox: a production voice leadership-coach
built on the **OpenAI Realtime API (speech-to-speech, "S2S")** feels *robotic* and
has high *latency*. The standard advice is to move to a **cascaded pipeline**
(STT → LLM → TTS) using ElevenLabs (Flash v2.5 / Turbo v2.5) or Cartesia Sonic for
TTS, possibly orchestrated by Vapi or ElevenLabs Conversational AI. Rather than
rebuild a production app on a hunch, measure the tradeoff here first.

That is ONE example of the class of question this sandbox answers. Others it must
handle equally well: "is a cloned voice worth the latency?", "Deepgram vs
gpt-4o-transcribe for STT?", "gpt-4o-mini vs claude-haiku for the LLM leg?", "what
VAD window best fits a transactional booking agent?". The framework is the product;
the coaching decision is just the first thing run through it.

The core question the framework must answer with numbers, for whatever architecture
is under test:
> How do two voice-agent configurations compare on end-to-end turn latency, cost
> per minute, perceived naturalness, and barge-in responsiveness — and are the
> differences statistically real or just noise?

Keep the scenario library broad (see SCENARIOS) so the sandbox is useful to anyone
testing voice-architecture decisions, not just the coaching case.

## PRODUCTION-TRANSFER CAVEAT (read before trusting any number)

A common production setup uses the **browser WebRTC path** direct to OpenAI, while
this sandbox's S2S brain uses a **server-side WebSocket** path. Network topology
differs, so absolute latency does NOT transfer 1:1 between them. The framework must
therefore measure BOTH paths (see WebRTC arm) and the report must state, per number,
whether it was measured over server-WS or browser-WebRTC. Never present a server-WS
latency as if it predicts a browser-WebRTC deployment (or vice versa). Whoever runs
the sandbox should be able to read off the correction factor between the two.

## THE SEAM YOU WILL BUILD ON

`apps/server/src/realtime/MediaBridge.ts` already isolates transport from brain.
`RealtimeSession.ts` IS the current S2S brain (server-side WS to OpenAI, pcm16).
The browser Orchestrator path uses WebRTC direct-to-OpenAI and bypasses
MediaBridge. Introduce a `VoiceBrain` interface that BOTH the existing S2S session
and a NEW cascaded pipeline implement, so the harness can drive either identically.

```ts
// apps/server/src/voice/VoiceBrain.ts  (new)
export interface VoiceBrain {
  connect(): Promise<void>;
  pushAudio(pcm16: Buffer): void;         // user audio in (24kHz mono)
  commitAudio?(): void;                    // end-of-user-turn signal
  cancel(): void;                          // barge-in: stop current agent output
  close(): void;
}
export interface VoiceBrainCallbacks {
  onAudioOut(pcm16: Buffer): void;
  onTranscriptDelta(role: 'user' | 'agent', text: string): void;
  onToolCalled?(name: string, args: unknown): void;
  onMetric(ev: MetricEvent): void;         // <-- the harness hook
  onEnded?(): void;
}
```

Extract `RealtimeVoiceBrain` from the current `RealtimeSession` WITHOUT changing
its behavior — the existing Twilio path must keep working. Then add
`CascadedVoiceBrain` implementing the same interface.

## PROVIDER ADAPTERS (pluggable, one file each, registry pattern like `src/tools/`)

All adapters live under `apps/server/src/voice/providers/`. Every streaming
adapter MUST emit timing metrics (see METRICS). Prefer WebSocket streaming APIs;
chunk LLM output to TTS on sentence boundaries to minimize time-to-first-audio.

- **STT** (`SttProvider.transcribeStream`): `DeepgramStt` (nova-3, true streaming,
  ~300ms — primary), `OpenAiTranscribeStt` (gpt-4o-transcribe streaming),
  `WhisperStt` (whisper-1 batch — include but flag it as high-latency/non-streaming
  so we can quantify why it's the wrong choice for cascaded).
- **LLM** (`LlmProvider.streamChat`, must expose TTFT): `OpenAiLlm`
  (gpt-4o-mini, gpt-4o), `AnthropicLlm` (claude-haiku-4-5, claude-sonnet-4-6 —
  add `@anthropic-ai/sdk`). Temperature 0 where supported for repeatability.
- **TTS** (`TtsProvider.synthesizeStream`, must expose TTFB): `OpenAiTts`
  (gpt-4o-mini-tts — baseline), `ElevenLabsTts` (eleven_flash_v2_5,
  eleven_turbo_v2_5, eleven_multilingual_v2; support a cloned/custom voice id via
  env), `CartesiaTts` (sonic-2). These are the "robotic vs natural" contenders.

Add keys to `.env.example`: `DEEPGRAM_API_KEY`, `ELEVENLABS_API_KEY`,
`ELEVENLABS_VOICE_ID`, `CARTESIA_API_KEY`, `ANTHROPIC_API_KEY`. Gate each arm on
key presence and skip (with a logged notice) if absent — never crash the matrix.

## METRICS (the core value — get this right)

A `MetricsCollector` timestamps a normalized per-turn event chain so S2S and
cascaded are directly comparable:

- `user_speech_end` (t0 — VAD endpoint / `input_audio_buffer.speech_stopped`)
- `stt_final` (cascaded only)
- `llm_first_token`, `llm_last_token` (cascaded only)
- `tts_first_byte` (cascaded only — this is TTS TTFB)
- `agent_first_audio` (t5 — first audio chunk reaching output; for S2S this is the
  first `response.audio.delta`)

**Primary metric: end-to-end perceived latency = agent_first_audio − user_speech_end.**

**Barge-in latency (first-class metric):** the time between the user starting to
speak *over* the agent and the agent's audio output actually stopping. Emit two
events — `user_barge_in_start` (VAD detects speech while agent audio is playing)
and `agent_audio_stopped` (last output chunk after `cancel()`). Barge-in latency =
`agent_audio_stopped − user_barge_in_start`. This is a distinct axis from turn
latency and often the bigger driver of "feels robotic / won't let me interrupt."
S2S handles this natively; the cascaded brain must implement it in `cancel()`
(stop TTS stream + flush buffered audio). Report p50/p95 alongside turn latency.
Barge-in only fires when a turn actually overlaps agent audio — see HARNESS MODES
for how each mode produces overlap (annotated `bargeIn` cue in replay; organic in
simulated-user/live). If a scenario never overlaps, report "not exercised," not 0.

Persist every turn and every barge-in event to a `runs` table (extend
`schema.prisma`) AND mirror to JSONL under `runs/<runId>/`. Persistence-first,
per repo principle #5. Every persisted turn records its `scenario` and `arm` so
the report can slice metrics by scenario (see SCENARIOS — the primary axis differs
per scenario).

Audio artifacts in this framework are **experiment-only test artifacts**, not
production call recordings. Fixtures and saved agent clips may be stored only for
consented test runs, synthetic fixtures, or other non-production evaluation data.
Keep them under `fixtures/` and `runs/`, keep them out of production
conversation persistence, and document retention/cleanup expectations in each run
manifest. The product's default policy remains transcript-only for real calls.

**False-endpointing rate (coaching-critical):** in replay, the fixture knows where
real turn boundaries are, so count every time the agent begins responding during an
intended within-turn pause. Report per scenario. This is the counterweight to
barge-in latency: a short VAD window lowers turn latency but raises false-
endpointing — the report must show both so the tradeoff is visible, not hidden.

## STATISTICAL RIGOR (so a difference is real, not noise)

S2S is non-deterministic and network latency is variable, so single runs lie.
Build this in from the start — put pure functions in `src/voice/stats.ts`:

- **Sample size:** each arm runs each fixture turn N usable times (default N=20;
  configurable, min 8). Because the first sample is discarded as warm-up, the
  runner collects N+1 total samples per (arm × turn) and reports N usable samples.
- **Report distributions, not point estimates:** for every latency metric emit
  p50, p95, mean, and standard deviation.
- **Confidence intervals:** 95% CI on the median via bootstrap resampling (no
  distribution assumption — latency is right-skewed). Pure function, unit-tested.
- **Pairwise comparison:** for each pair of arms, report the median difference in
  E2E latency with its bootstrap 95% CI, and mark a comparison **"significant"**
  only when the CI excludes zero. The report's headline claims ("Arm B is faster
  than Baseline") must cite the CI, not raw p50s.
- **Warm-up discard:** drop the first sample of each arm (cold-connection outlier)
  and note it in the report.
- **Outlier transparency:** never silently trim; report count of discarded/failed
  samples per arm.

## COST MODEL

`src/voice/pricing.ts` with per-provider constants (STT $/min, LLM $/1M in+out
tokens, TTS $/1M chars or $/min). Compute estimated **cost per conversation-minute**
per config. Make the source/date of each price a comment so it's auditable.

## HARNESS MODES

1. **Replay (deterministic, default, no phone needed):** fixtures live in
   `fixtures/scenarios/<name>/` = ordered `turn_NN_user.wav` files + `scenario.json`
   (topic, expected agent behavior). The runner feeds user WAVs in sequence into
   a `VoiceBrain`, waits for each agent response, records metrics, and SAVES agent
   audio to `runs/<runId>/turn_NN_agent.wav`. Scripted turns are ideal for latency,
   barge-in, and naturalness (identical input across arms).

   **Fixture annotations (required for two metrics — do not skip):**
   - *Within-turn pause markers* — each user turn's entry in `scenario.json` carries
     the byte/ms offsets of intended mid-thought pauses. Without these, the
     false-endpointing metric has no ground truth and cannot be computed. A turn with
     no marked pauses simply contributes no false-endpointing samples.
   - *Barge-in cues* — to exercise barge-in in replay, a turn can be flagged
     `bargeIn: true` with an offset; the runner starts playing that user WAV *while
     the agent is still emitting audio from the prior turn* (rather than waiting), so
     `user_barge_in_start` / `agent_audio_stopped` actually fire. Turns without this
     flag use the normal wait-for-response sequencing. If NO fixture in a scenario
     carries a barge-in cue, the report shows barge-in as "not exercised" for that
     scenario — never as 0ms.
2. **Simulated-user multi-turn (adaptive coherence):** for testing whether an arm
   holds a coherent conversation — not just single-turn latency — add a
   `SimulatedUser` driver. An LLM plays a consistent persona (defined in
   `scenario.json`: role, presenting issue/goal, emotional arc, terseness,
   interrupt-propensity) and generates each next user turn *conditioned on the
   agent's previous reply*, then renders it to audio via a FIXED TTS voice (held
   constant across arms so the agent input is comparable). A persona with high
   interrupt-propensity also organically produces barge-in events under real timing.
   Cap at K turns or until a goal/end condition. This exercises multi-turn coherence
   that scripted replay cannot. Because the user turns now differ per arm, DO NOT use
   this mode for head-to-head latency claims — use it for the quality judge and for
   surfacing breakdowns (agent loses thread, over-directs, ignores emotion, fails the
   task). Keep the simulated-user LLM/voice identical across arms and log its config
   in the run manifest.
3. **Live (realism, opt-in):** place a real Twilio call to a phone using a chosen
   config, for barge-in / real-network testing. Manual scoring.

## WebRTC BROWSER-PATH ARM (production-transfer accuracy)

Because production voice agents commonly use browser WebRTC, add a browser-measured
latency arm so the numbers transfer to that deployment shape:

- In `apps/web`, build a minimal harness page that opens a WebRTC session to OpenAI
  Realtime (mirroring the standard broker flow: server mints ephemeral token via the
  existing `/api/sessions/orchestrator`, browser connects direct).
- Timestamp in-browser: `user_speech_end` → `agent_first_audio` off the remote media
  stream / data-channel events.
- Report browser-WebRTC numbers as a SEPARATE arm from the server-WS baseline,
  clearly labeled. The gap between them IS the "how much does this sandbox under/over-
  state a browser deployment's latency" correction factor — call that out explicitly
  in the report.

### Two input modes — support BOTH, selectable per run (`inputMode` flag)

They answer different questions; the report must label which mode produced each
browser-WebRTC number, and must NOT pool the two into one aggregate.

- **`fixture` (deterministic, default) — for cross-path comparability.** Play the
  same fixture user WAVs through the mic path (WebAudio into the peer connection, or
  a virtual input device). Identical input to the server-WS arm, so the server-WS ↔
  browser-WebRTC gap is a clean apples-to-apples transport correction factor. Slightly
  artificial: synthesized/replayed audio lacks real-mic characteristics (room noise,
  AGC, echo cancellation, codec quirks), which can move VAD endpointing and STT.
- **`live` (realistic) — for absolute production-fidelity numbers.** A human speaks
  the turns into a real microphone through the browser's real audio pipeline (getUserMedia
  → AGC/echo-cancel/noise-suppression → Opus). Most faithful to what real users
  experience, but non-deterministic and not directly comparable to the fixture-fed
  server-WS arm (different input each run, human-timed pauses). Use it to validate
  that the fixture arm's ranking still holds under real audio, and to get a
  production-fidelity absolute latency — not for tight A/B deltas.

Recommended use: run `fixture` mode for the head-to-head matrix (comparability), then
a smaller `live` pass on the top 1–2 arms to confirm the finding survives real-mic
audio. If the `live` ranking disagrees with `fixture`, that disagreement is itself a
finding — surface it prominently (it means real-mic audio characteristics, not
transport, are driving the result).

## QUALITY / NATURALNESS (be honest about what's automatable)

- **Transcript/task quality:** LLM-as-judge with a per-scenario rubric (the rubric
  is defined in `scenario.json` — e.g. coaching = reflective listening,
  non-directive, warmth, brevity; booking = task completion, correct info captured).
  Automatable — include it. Run it over simulated-user multi-turn transcripts too,
  for coherence scoring.
- **Naturalness / prosody (the "robotic" question):** CANNOT be derived from text.
  Build a **blind A/B listening page** in `apps/web` (see dashboard) that plays two
  clips of the SAME turn from two configs, hides which is which, records the
  listener's vote, and aggregates preference into a win-rate with a 95% CI (reuse
  `stats.ts`). Do not fabricate an objective naturalness score.

## EXPERIMENT SCENARIOS (the situation library — axis isolation, not variety)

Each scenario stresses a DIFFERENT part of the stack, so a provider that wins one
may lose another. Ship these as `fixtures/scenarios/<name>/scenario.json`. Two
architectural directions — the simulated-user (or fixture WAVs) plays a different
ROLE in each:

- **Inbound (agent talks TO the user):** agent is the coach/assistant, the human is
  the end user. (Coaching, difficult conversation, quick Q&A, multilingual.)
- **Outbound (agent talks to a THIRD PARTY on the user's behalf):** agent is the
  caller, the human plays a receptionist / colleague / IVR. Maps to the sandbox's
  existing `doctor_appointment` and `group_coordination` playbooks — reuse them.

These six are a starter set spanning the axes — anyone extending the sandbox adds a
new situation as one more `scenario.json` (+ fixture WAVs or a simulated-user
persona), no code change:

| Scenario | Dir | Simulated-user role | Primarily stresses | Headline metric(s) | VAD / turn-taking implication |
|----------|-----|---------------------|--------------------|--------------------|-------------------------------|
| `coaching_reflective` | Inbound | A leader thinking aloud about a goal; pauses mid-thought | Naturalness, **silence tolerance** | Naturalness A/B win-rate; **false-endpointing rate** | LONG silence window — agent must NOT interrupt thinking pauses |
| `difficult_conversation` | Inbound | A distressed report venting; interrupts the agent | Prosody, empathy, **barge-in** | Barge-in latency p50; naturalness | Must yield instantly when talked over |
| `doctor_appointment` | Outbound | A clinic receptionist + IVR phone tree | **Tool-calling**, latency, DTMF | Turn latency p50; tool-call correctness | SHORT window — transactional, snappy hand-offs |
| `team_coordination` | Outbound | A busy colleague giving terse availability | Brevity, **turn efficiency** | Cost/min; info-capture completeness | Medium; agent should be concise, few turns |
| `quick_scheduling_qa` | Inbound | User firing short factual questions | **Raw latency** | E2E latency p50/p95 | Short window; pure speed test |
| `multilingual_accented` | Inbound | User with a non-native accent / code-switching | **STT robustness**, multilingual TTS | STT word-error proxy; naturalness | Standard; isolates STT/TTS language handling |

Each `scenario.json` should carry: `name`, `direction` (`inbound`|`outbound`),
`simulatedUser` (persona: role, presenting issue/goal, emotional arc, terseness,
interrupt-propensity, language/accent), `agentPersona` (which existing agent/
playbook, or an inline system prompt), `qualityRubric` (the LLM-judge criteria for
this scenario), `turnCount` cap, `endCondition`, and `primaryAxis` (so the report
can highlight the metric that matters for THIS scenario rather than drowning it in
the full grid).

### Scenario-dependent config (important — do NOT use one VAD setting everywhere)

Turn-detection tuning is scenario-specific and is itself an experiment variable.
Coaching that interrupts a thinking pause feels worse than coaching that's slightly
slow; a booking agent that pauses 600ms after every receptionist sentence feels
broken. So:

- Make `silence_duration_ms` / endpointing a per-scenario (and per-arm) parameter,
  not a global constant.
- Add a **false-endpointing rate** metric: count how often the agent starts
  responding during an intended within-turn pause (detectable in replay because the
  fixture knows where real turn boundaries are). This is the metric that proves
  whether a short VAD window is buying latency at the cost of interrupting people —
  the single most important number for the coaching scenarios, and the mirror image
  of barge-in latency.

### Scenario × arm matrix (control the combinatorial cost)

Full cross-product (7 arms × 6 scenarios × N=20 × K turns) is expensive and mostly
redundant. Instead:

- Run ALL arms against **2–3 anchor scenarios** that span the axes (recommend
  `coaching_reflective`, `doctor_appointment`, `difficult_conversation`).
- Run the remaining scenarios against only the **top 2–3 arms** that survive the
  anchors.
- The runner takes an explicit `(arm × scenario)` inclusion list; log every skipped
  cell so "not tested" is never mistaken for "tested and equal." Report cost/tokens
  spent per cell so the budget is visible.

## EXPERIMENT MATRIX (implement as config objects; runner iterates)

| Arm | Arch | STT | LLM | TTS / Voice | Notes |
|-----|------|-----|-----|-------------|-------|
| Baseline | S2S (server-WS) | — | gpt-realtime | marin, VAD 600ms | reference S2S brain |
| A | S2S (server-WS) | — | gpt-realtime | cedar, VAD 450ms | cheap prosody+latency knobs |
| WebRTC | S2S (browser) | — | gpt-realtime | marin, VAD 600ms | production-transfer reference |
| B | Cascaded | Deepgram | gpt-4o-mini | ElevenLabs Flash v2.5 | latency-optimized |
| C | Cascaded | Deepgram | claude-haiku-4-5 | Cartesia Sonic-2 | alt stack |
| D | Cascaded | Deepgram | gpt-4o-mini | ElevenLabs Turbo v2.5 (cloned voice) | voice-identity play |
| E | Vendor E2E | — | — | ElevenLabs Conversational AI | whole-agent, measure E2E only |

Arm E is optional/last and only end-to-end-measurable (you don't control its
internals) — still worth a latency+naturalness data point.

## REPORTING & DASHBOARD

Two outputs from `src/voice/report.ts`:

1. **Markdown report** — the decision doc: headline findings (each latency claim
   citing its bootstrap 95% CI and its measurement path), the matrix table, the
   production-transfer correction factor, and a recommendation.
2. **Rich self-contained HTML dashboard** — a single shareable file (e.g. to bring
   to a review or hand to a teammate). Apply the **decision dashboard standard**:
   distinctive, polished, production-grade, and built for comparing arms quickly —
   not a bare metrics table. It must include:
   - Config × metrics table: [p50 E2E, p95 E2E, mean±sd, 95% CI, STT ms, LLM TTFT,
     TTS TTFB, barge-in p50, cost/min, quality score, naturalness A/B win-rate].
   - A latency distribution chart per arm (not just point estimates) and a pairwise-
     significance view (which arms beat which, CI-backed).
   - Inline `<audio>` players for saved clips per arm/turn.
   - The **blind A/B listening widget** embedded (plays two same-turn clips, hides
     identity, POSTs the listener's vote back to the server; results feed the
     naturalness win-rate + CI).
   - A clear "measured over: server-WS | browser-WebRTC" badge on every latency row.
   - A scenario filter, so the dashboard can be read one situation at a time.

## BUILD PHASES (ship each phase working; typecheck after each)

0. **Instrument the EXISTING S2S path** with MetricsCollector, and add `stats.ts`
   (bootstrap CI, percentiles, pairwise significance) with unit tests — you need it
   here to state the baseline honestly. Then print a baseline p50/p95 end-to-end
   latency (N≥20, warm-up discarded, with bootstrap CI). This is the most important
   early deliverable — do it first, before any refactor.
1. Extract `VoiceBrain` interface; wrap current session as `RealtimeVoiceBrain`
   (behavior identical; Twilio path still works).
2. Provider interfaces + one adapter each (Deepgram, gpt-4o-mini, ElevenLabs Flash).
3. `CascadedVoiceBrain` (STT→LLM→TTS, sentence-chunked) with barge-in via `cancel()`
   AND barge-in latency instrumentation.
4. Replay harness + fixtures + `runs` persistence + N-sample loop.
   Ship the six scenario `scenario.json` files + the `coaching_reflective` and
   `doctor_appointment` fixtures first (they anchor the matrix and span inbound/
   outbound); wire the outbound scenarios to the existing `doctor_appointment` /
   `group_coordination` playbooks.
5. Matrix runner (takes the `arm × scenario` inclusion list) + false-endpointing
   metric + markdown report + rich HTML dashboard (metrics sliceable by scenario,
   each scenario surfacing its `primaryAxis`).
6. Naturalness blind-A/B listening widget (embedded in dashboard) + win-rate CI.
7. WebRTC browser-path arm in `apps/web` — both `inputMode`s (`fixture` default for
   comparability, `live` for real-mic fidelity); label the mode on every number.
8. Simulated-user multi-turn driver + coherence judging.
9. (Optional) ElevenLabs Conversational AI arm.

## GUARDRAILS

- Do NOT break the existing Twilio/S2S path or the browser Orchestrator flow.
- Reuse existing registries (`tools/`, `playbooks/`, `agents/`); put all new code
  under `src/voice/`. Follow repo principles: interfaces over impls, pure functions
  for metric aggregation AND statistics (unit-tested), persistence-first, events
  over direct calls.
- TypeScript strict, ESM (`import`/`export`), match existing style. `npm run
  typecheck` clean after every phase. Secrets only via `.env`.
- If a provider key is missing, skip that arm gracefully with a logged notice.
- Every latency number carried through to the report MUST retain its measurement
  path label (server-WS vs browser-WebRTC) and its sample count. No unlabeled
  aggregates.
- **Missing ≠ zero, everywhere.** Any metric a given arm/scenario/mode did not
  actually produce (barge-in with no overlap, false-endpointing with no marked
  pauses, cascaded-only stages on an S2S arm, a skipped matrix cell) renders as "n/a"
  or "not exercised" — NEVER as 0, blank, or a silently dropped row. A zero must mean
  a measured zero.

## BEFORE YOU START — ask the operator these, then proceed:

1. Which provider API keys are available right now? (gates which arms run)
2. Is Twilio/live-call testing in scope now, or replay-only for the first pass?
3. For fixtures — record real user-turn WAVs, or generate synthetic ones via TTS?
   Which of the six starter scenarios matter most for this run (default anchors:
   `coaching_reflective`, `doctor_appointment`, `difficult_conversation` — a
   deliberately broad span so the sandbox proves out across use cases, not just one)?
4. Anthropic LLM in the mix, or OpenAI-only for the first pass?
5. Default sample size N per arm (suggest 20; lower to 8 for a fast first pass)?
6. Which `arm × scenario` cells to run first? (Controls cost — default: all arms on
   the 3 anchors, then the top arms on the remaining scenarios.)

If the operator has no preference on 3/6, use the anchor-first default: run all
arms on `coaching_reflective`, `doctor_appointment`, and
`difficult_conversation`, then run only the top 2–3 arms on the remaining
scenarios. This keeps costs bounded while still spanning inbound, outbound,
latency, naturalness, false-endpointing, and barge-in behavior.

Deliver Phase 0's baseline latency number — with its bootstrap 95% CI and
measurement-path label — before moving on.
