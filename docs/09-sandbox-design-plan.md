# Voice Agent Sandbox Design Plan

## Purpose

The sandbox exists to help teams make evidence-based decisions about voice-agent
architecture, implementation, and user experience before they commit to a
production build.

It is not only a benchmark runner. It should answer questions such as:

- Which architecture should we use for this workflow?
- Which provider or model combination gives the best tradeoff?
- Which turn-taking settings feel natural without cutting users off?
- Which runtime path best matches production: browser, phone, managed platform,
  server WebSocket, or edge?
- Which UX behavior fails under latency, interruption, language changes, or tool
  delays?

The sandbox should be useful to two audiences:

- **Newcomers** who need guided decisions, defaults, and plain-language tradeoffs.
- **Experienced builders** who need precise controls, traces, statistics, and
  extensible provider/runtime adapters.

## Current State

The repo already has the foundation:

- CLI and web entrypoints for experiments use the same backend.
- `VoiceBrain` defines a common interface for comparable arms.
- Server-side S2S and cascaded arms exist.
- Replay mode, scenario manifests, run persistence, JSONL output, reports, and
  web experiment screens exist.
- Metrics cover core turn latency and some cascaded pipeline stages.
- Optional provider keys gate provider-specific arms.

Important gaps remain:

- Some provider adapters are batch-oriented rather than true streaming.
- Browser WebRTC and vendor end-to-end arms are represented but not fully
  measured.
- Reports are not yet decision-grade.
- The trace/debug view is minimal.
- Failure injection, topology comparisons, compliance decisions, multilingual
  routing, and human handoff experiments are not yet first-class.

## Design Principles

1. **Decisions first.** Every experiment should name the decision it helps make,
   the options being compared, and the criteria for choosing.
2. **Production path matters.** Results must label whether they came from
   browser WebRTC, server WebSocket, telephony, managed platform, or replay.
3. **Voice UX is timing-sensitive.** Turn-taking, interruption, silence,
   progress cues, and audio playback behavior are first-class metrics.
4. **Architecture is more than provider choice.** The sandbox must compare
   topologies, runtime paths, orchestration models, and operational controls.
5. **Reports must be explainable.** A result should show not just which arm won,
   but why: latency stage, turn event, tool delay, barge-in failure, cost, or
   quality score.
6. **Defaults should teach.** New users should start from curated templates
   instead of building a matrix from scratch.
7. **Advanced users should not be boxed in.** Experienced users need explicit
   manifests, adapters, thresholds, fixtures, and raw traces.

## Decision Categories

### Basic Decisions

Basic decisions are the first decisions a team should make. They should be
available as guided templates in the web UI and documented in plain language.

| Decision | Options | What It Teaches | Primary Metrics |
| --- | --- | --- | --- |
| Build path | Managed platform, custom cascaded, S2S realtime | How much control vs speed of implementation the team wants | Setup complexity, latency, extensibility |
| Interaction channel | Browser, phone, both | How user context changes audio, latency, and UX | E2E latency, barge-in, audio quality |
| Voice architecture | S2S vs cascaded STT/LLM/TTS | Whether simpler orchestration beats modular control | E2E latency, naturalness, cost |
| First workflow | Coaching, booking, support, intake | Whether the agent has a narrow enough job | Task success, tool correctness |
| Turn-taking setting | Conservative, balanced, aggressive | Why faster responses can cause false endpointing | Latency, false endpointing, missed response |
| Voice choice | Baseline TTS, premium TTS, cloned voice | Whether naturalness is worth latency/cost | Listening score, TTFB, cost |
| Tool use | No tools, read-only tools, side-effect tools | How much deterministic backend control is needed | Tool correctness, tool latency |
| Data policy | Transcript-only, audio artifacts for tests, retained audio | What privacy and compliance tradeoffs exist | Retention risk, replayability |

### Advanced Decisions

Advanced decisions are for teams already validating production architecture.
They should be available through detailed manifests and expert UI controls.

| Decision | Options | What It Teaches | Primary Metrics |
| --- | --- | --- | --- |
| Runtime topology | Browser WebRTC, server WebSocket, telephony bridge, LiveKit, Pipecat, Vapi, edge | Which production shape matches the use case | Path-specific latency, reliability |
| Turn event source | Provider turn events, VAD, hybrid, fixed silence | Which layer owns conversation boundaries | False endpointing, interruption success |
| Streaming strategy | True streaming STT/TTS, sentence chunking, batch fallback | Where latency accumulates | STT final, LLM TTFT, TTS TTFB |
| Multilingual routing | Unified multilingual stream, language-specialized stream | Whether continuity or specialization matters more | Language switch success, quality |
| Multi-agent design | Single agent, phase agents, supervisor/handoff | Whether specialization improves task outcomes | Task success, context drift |
| Human handoff | Clean transfer, warm transfer, agent assist | How AI and humans share context | Handoff success, repeated-user-info rate |
| Failure behavior | Retry, fallback provider, canned audio, escalation | What happens when dependencies fail | Dead-air rate, recovery time |
| Security controls | Short-lived tokens, region routing, PII redaction, audit logs | Which controls are required before production | Policy pass/fail, trace completeness |
| Cost controls | Small model routing, provider fallback, early exit | How to manage cost without harming UX | Cost/minute, quality delta |
| Observability | Raw logs, event traces, dashboards, SLO alerts | Whether the system can be debugged and operated | Trace completeness, alert coverage |

## Experiment Topologies

The sandbox should model these topologies as named architecture templates:

1. **Baseline managed realtime agent**
   A single persistent realtime session handles perception, reasoning, and speech.
   Useful for speed and low orchestration overhead.

2. **Custom cascaded pipeline**
   Streaming STT feeds an LLM, sentence chunks feed streaming TTS. Useful when
   provider choice, debugging, and component-level control matter.

3. **Function-calling agent**
   The agent emits structured tool calls, deterministic backend code executes
   side effects, and the result is reintegrated before speaking.

4. **Telephony agent**
   PSTN/SIP audio enters through Twilio or an equivalent bridge. Useful for IVR,
   DTMF, call lifecycle, voicemail, and handoff decisions.

5. **Browser WebRTC agent**
   Browser audio goes directly through a realtime WebRTC path. Useful for
   production-transfer latency when the product runs in the browser.

6. **LiveKit or room-based agent**
   The agent joins a realtime media room as a participant. Useful for multi-party,
   meetings, agent assist, and WebRTC-native products.

7. **Pipecat or graph pipeline**
   STT, LLM, tools, and TTS are nodes in a graph. Useful for open orchestration and
   research-style pipeline control.

8. **Managed platform wrapper**
   Platforms such as Vapi, Retell, or enterprise CX tools own orchestration while
   speech providers are swappable. Useful for speed and operational delegation.

9. **Edge or local runtime**
   Audio, inference, or orchestration runs close to the device. Useful for kiosks,
   offline operation, privacy, and deterministic latency.

## Core Sandbox Modules

### Decision Catalog

A structured catalog of decision templates. Each template includes:

- Decision question.
- Recommended audience level: basic or advanced.
- Candidate arms.
- Required providers and keys.
- Required fixtures or live mode.
- Metrics to trust.
- Metrics to ignore.
- Common failure modes.
- Recommended next experiment.

### Experiment Builder

The web and CLI should both build the same manifest. The builder should support:

- Guided basic templates.
- Advanced manifest editing.
- Provider availability checks.
- Scenario selection.
- Runtime path selection.
- Sample size and warm-up controls.
- Clear warnings when a result is not production-transferable.

### Scenario Library

Scenarios should cover voice-agent behavior, not only model performance:

- Reflective coaching.
- Doctor appointment or IVR booking.
- Difficult conversation.
- Customer support lookup.
- Intake with structured fields.
- Multilingual accented/code-switching.
- Tool delay and progress cue.
- User interruption/barge-in.
- Human handoff.
- Noisy or low-bandwidth phone audio.

### Trace Timeline

Every run should produce a timeline that shows:

- User audio segments.
- Partial and final transcripts.
- Turn events.
- Agent thinking.
- Tool calls.
- First token and last token.
- TTS first byte.
- Agent first audio.
- Barge-in start and stop.
- Errors, retries, reconnects, and provider fallbacks.

### Decision Report

Reports should end with a recommendation section:

- Decision answered.
- Recommended option.
- Confidence level.
- Why it won.
- Where it lost.
- Cost impact.
- UX risk.
- Production-transfer caveat.
- Next experiment.

## Teaching Experience

The sandbox should include a teach module for decision makers. It should be
available as documentation first and later as an in-app learning view.

The teach module should:

- Explain each decision in plain language.
- Show what can go wrong.
- Provide sample traces and audio clips.
- Clarify which metrics matter for each decision.
- Distinguish demo quality from production quality.
- Offer a recommended first experiment.

See `docs/11-decision-teaching-module.md` for the initial curriculum.

