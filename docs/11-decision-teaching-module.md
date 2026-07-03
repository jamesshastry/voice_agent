# Voice Agent Decision Teaching Module

## Purpose

This module teaches decision makers what each voice-agent decision means, what
tradeoffs are involved, and which sandbox experiment can provide evidence.

It is written for mixed audiences:

- Product leaders deciding what experience to ship.
- Engineering leaders deciding what architecture to own.
- Developers choosing providers, libraries, and runtime paths.
- Designers evaluating whether the agent feels natural and trustworthy.

## How To Use This Module

1. Start with the basic lessons if the team has not built a production voice
   agent before.
2. Use the advanced lessons when the team is comparing production architectures.
3. For each lesson, run the recommended sandbox experiment.
4. Read the trace before reading only the final score.
5. Treat every result as scoped to the scenario, channel, and runtime path tested.

## Basic Lessons

### 1. Build Path: Managed Platform Or Custom Stack

**Question:** Should we use a managed voice-agent platform or build our own
orchestration?

**What it means:** A managed platform can get a working agent live quickly. A
custom stack gives more control over timing, tools, providers, data, and
debugging.

**Tradeoffs:**

- Managed platforms reduce implementation effort but can hide failure causes.
- Custom stacks expose control but require streaming, state, cancellation,
  observability, and provider integration work.
- Hybrid approaches can start managed and move custom for the parts that matter.

**Run this experiment:** `build-path`.

**Look at:** setup complexity, E2E latency, trace detail, tool support, cost,
provider portability.

### 2. Architecture: Speech-To-Speech Or Cascaded

**Question:** Should the agent use one realtime speech-to-speech model or a
cascaded STT -> LLM -> TTS pipeline?

**What it means:** S2S can reduce orchestration and preserve conversational
timing. Cascaded systems are easier to inspect and let you choose the best STT,
LLM, and TTS separately.

**Tradeoffs:**

- S2S may feel faster and simpler, but can be harder to debug or steer.
- Cascaded pipelines can improve voice quality and control, but every stage adds
  latency and cancellation complexity.
- Cascaded systems only become production-relevant when STT and TTS are truly
  streaming.

**Run this experiment:** `s2s-vs-cascaded`.

**Look at:** E2E latency, STT final, LLM TTFT, TTS TTFB, first audio, barge-in,
naturalness listening results.

### 3. Channel: Browser Or Phone

**Question:** Is this agent primarily a browser experience, a phone experience,
or both?

**What it means:** Browser and phone audio paths have different codecs, latency,
permissions, noise behavior, and user expectations.

**Tradeoffs:**

- Browser WebRTC can support richer UI feedback and direct realtime paths.
- Phone agents must handle PSTN latency, 8 kHz audio, DTMF, voicemail, call
  lifecycle, and transfers.
- A result from server replay may not transfer directly to browser or phone.

**Run this experiment:** `browser-vs-server-path` and `phone-agent-runtime`.

**Look at:** path-labeled latency, barge-in, audio quality, failure recovery,
DTMF or call-control events.

### 4. Turn-Taking: Fast Or Patient

**Question:** Should the agent respond as soon as possible or wait longer to avoid
cutting people off?

**What it means:** Voice UX depends heavily on when the agent decides a user is
done speaking.

**Tradeoffs:**

- Aggressive endpointing lowers latency but increases false starts.
- Conservative endpointing avoids interruptions but can feel slow.
- Different workflows need different settings. Coaching often needs patience;
  booking can be snappier.

**Run this experiment:** `vad-speed-vs-false-endpointing`.

**Look at:** E2E latency, false endpointing, missed response, talks-over-user,
barge-in success.

### 5. Voice Quality: Naturalness Or Speed

**Question:** Is a premium or cloned voice worth extra latency and cost?

**What it means:** Naturalness is not visible in transcripts. It must be judged
from audio clips.

**Tradeoffs:**

- Premium voices may sound better but can increase TTS first byte latency.
- Cloned voices can help brand/persona but may introduce consistency and consent
  questions.
- The best voice for coaching may not be the best voice for transactional calls.

**Run this experiment:** `tts-naturalness-vs-latency`.

**Look at:** blind listening score, TTS TTFB, first audio, cost per minute,
persona consistency.

### 6. Tool Use: Conversation Or Action

**Question:** Does the agent only talk, or does it need to take actions?

**What it means:** Tool use turns the agent into a system that can read data,
write data, book appointments, send messages, or escalate.

**Tradeoffs:**

- Tool calls improve usefulness but introduce delay, validation, permissions, and
  failure handling.
- The model should decide what action is needed; deterministic code should
  execute it.
- The agent must not claim success before the tool actually succeeds.

**Run this experiment:** `tool-use-reliability`.

**Look at:** tool selection, argument correctness, tool latency, progress cues,
hallucinated confirmations.

### 7. Data Policy: What Should Be Stored

**Question:** Should the system store transcripts, audio, both, or neither?

**What it means:** Stored data helps debugging and evaluation, but increases
privacy, security, and compliance risk.

**Tradeoffs:**

- Transcript-only reduces risk but limits audio-level debugging.
- Test audio artifacts are useful for sandbox evaluation but should not become
  production call recording by accident.
- Audio recording may require explicit consent depending on jurisdiction.

**Run this experiment:** `data-policy-review`.

**Look at:** retention settings, consent disclosure, PII redaction, audit logs,
artifact location.

## Advanced Lessons

### 8. Runtime Topology

**Question:** Which production topology should the team use?

**Options:** server WebSocket, browser WebRTC, telephony bridge, LiveKit room,
Pipecat graph, Vapi/Retell managed platform, enterprise CX platform, edge/local.

**Tradeoffs:**

- Server WebSocket centralizes control but may not match browser production
  latency.
- Browser WebRTC matches browser products but requires client-side measurement.
- Telephony adds call lifecycle, DTMF, codec, and transfer concerns.
- Room-based systems fit multi-party and agent-assist workflows.
- Edge systems improve locality and privacy but constrain models and operations.

**Run this experiment:** `runtime-topology`.

**Look at:** path-labeled latency, reliability, trace completeness, operational
ownership.

### 9. Turn Event Source

**Question:** Which component owns turn boundaries?

**Options:** provider turn events, custom VAD, hybrid, fixed silence windows.

**Tradeoffs:**

- Provider events can be more conversationally aware.
- Custom VAD is portable but can desynchronize from STT.
- Multiple turn detectors can conflict and cause early or late responses.

**Run this experiment:** `turn-event-source`.

**Look at:** false endpointing, turn resumed events, missed response, talks-over
rate.

### 10. Streaming Strategy

**Question:** Is every stage truly streaming?

**What it means:** Batch STT or batch TTS can make an architecture look modular
but feel slow.

**Tradeoffs:**

- True streaming improves perceived latency and barge-in handling.
- Sentence chunking reduces TTS delay but can produce awkward phrasing if chunks
  are too short.
- Batch baselines are useful only when labeled honestly.

**Run this experiment:** `streaming-strategy`.

**Look at:** STT partial/final, LLM TTFT, TTS TTFB, first audio, cancellation.

### 11. Multilingual Routing

**Question:** Should one stream handle multiple languages or should the system
route to language-specific models?

**Tradeoffs:**

- Unified multilingual streams preserve continuity and handle code-switching.
- Specialized streams may improve accuracy or cost for a stable language.
- Switching voices mid-session must not reset context or persona.

**Run this experiment:** `multilingual-routing`.

**Look at:** language detection stability, switch success, persona consistency,
localized repair quality.

### 12. Multi-Agent And Handoff

**Question:** Should one agent handle the whole workflow or should specialized
agents handle phases?

**Tradeoffs:**

- A single agent preserves continuity but can accumulate prompt and context
  complexity.
- Phase agents are easier to evaluate but require clean summaries and handoff
  rules.
- Human handoff must preserve context so the user does not repeat themselves.

**Run this experiment:** `multi-agent-handoff`.

**Look at:** task success, context drift, summary quality, transfer success,
repeated-user-info rate.

### 13. Failure Recovery

**Question:** What should the user experience when a dependency fails?

**Tradeoffs:**

- Silent failure creates dead air.
- Progress cues preserve trust but can become annoying if overused.
- Fallback providers improve resilience but increase complexity and cost.
- Escalation is often better than trapping the user in a broken loop.

**Run this experiment:** `failure-recovery`.

**Look at:** dead-air rate, recovery time, fallback success, user-facing message,
trace of failed component.

### 14. Compliance And Guardrails

**Question:** Which controls are required before real users use this agent?

**Tradeoffs:**

- Input moderation protects the model from unsafe requests.
- Output filtering matters because spoken content cannot be retracted.
- Short-lived tokens reduce credential exposure in browser/mobile clients.
- Regional routing and retention controls may determine which providers are
  acceptable.

**Run this experiment:** `compliance-guardrails`.

**Look at:** policy pass/fail, redaction, consent disclosure, audit events,
blocked unsafe output.

## Recommended Learning Paths

### Newcomer Path

1. Build path.
2. S2S vs cascaded.
3. Browser vs phone.
4. Turn-taking.
5. Voice quality.
6. Tool use.
7. Data policy.

### Experienced Builder Path

1. Runtime topology.
2. Turn event source.
3. Streaming strategy.
4. Tool-use reliability.
5. Failure recovery.
6. Multilingual routing.
7. Compliance and guardrails.
8. Decision-grade report review.

## Decision Report Checklist

A decision is ready only when the report answers:

- What decision was tested?
- Which options were compared?
- Which scenario and channel were used?
- Which metrics are trustworthy for this decision?
- Which option won and why?
- What was the cost and UX tradeoff?
- What production caveat remains?
- What should be tested next?

