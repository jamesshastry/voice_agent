# Voice Agent Sandbox Implementation Plan

## Goal

Build the sandbox into a decision system for voice-agent architecture, provider,
runtime, and UX choices. The implementation should keep CLI and web feature parity:
two entrypoints, one backend, one manifest model, one run store, one report model.

## Non-Goals

- Do not turn the sandbox into a generic hosted benchmarking service yet.
- Do not optimize for every provider before the core experiment model is solid.
- Do not treat synthetic metrics as a replacement for listening tests.
- Do not store production call audio by default.

## Phase 0: Documentation And Alignment

Status: in progress.

Deliverables:

- Add design plan: `docs/09-sandbox-design-plan.md`.
- Add implementation plan: `docs/10-sandbox-implementation-plan.md`.
- Add teaching module: `docs/11-decision-teaching-module.md`.
- Update README and `docs/08-experimentation-prompt.md` so the current docs are
  not stale.

Acceptance criteria:

- Newcomers can find the recommended reading path.
- Experienced builders can find the implementation roadmap.
- The older prompt is clearly positioned as historical build context, not the
  only source of truth.

## Phase 1: Decision Catalog

Purpose: make experiments decision-driven instead of arbitrary arm matrices.

Implementation:

- Add a `DecisionTemplate` type:
  - id
  - level: `basic | advanced`
  - question
  - description
  - candidate arms
  - scenarios
  - trusted metrics
  - ignored metrics
  - required capabilities
  - recommended sample size
  - report guidance
- Add seed templates:
  - `build-path`
  - `s2s-vs-cascaded`
  - `browser-vs-server-path`
  - `vad-speed-vs-false-endpointing`
  - `tts-naturalness-vs-latency`
  - `tool-use-reliability`
  - `phone-agent-runtime`
  - `multilingual-routing`
  - `human-handoff`
  - `failure-recovery`
- Expose templates through:
  - CLI list/select command.
  - Web experiment creation flow.

Acceptance criteria:

- A user can start from a plain-English decision and produce an experiment
  manifest.
- Both CLI and web produce the same manifest shape.
- Missing provider keys produce skip notices, not crashes.

## Phase 2: Event Model And Trace Timeline

Purpose: explain why a decision won or lost.

Implementation:

- Expand metric events beyond the current minimal set:
  - `user_speech_start`
  - `user_speech_end`
  - `eager_end_of_turn`
  - `turn_resumed`
  - `agent_thinking_start`
  - `agent_thinking_end`
  - `agent_started_speaking`
  - `agent_audio_done`
  - `playback_cancel_requested`
  - `playback_cancelled`
  - `tool_call_started`
  - `tool_call_finished`
  - `tool_call_cancelled`
  - `provider_warning`
  - `provider_error`
  - `reconnect_started`
  - `reconnect_succeeded`
  - `fallback_started`
  - `fallback_succeeded`
- Persist raw events and derived spans.
- Add a web trace timeline per run/turn.
- Add report links from summaries to traces.

Acceptance criteria:

- Each turn has a reconstructable timeline.
- Reports can attribute latency to STT, LLM, TTS, tool, playback, or transport.
- Barge-in and cancellation are visible as event sequences.

## Phase 3: VAQI-Style Voice UX Metrics

Purpose: measure conversation feel, not only provider speed.

Implementation:

- Add derived metrics:
  - E2E response latency.
  - Missed response/dead-air rate.
  - Barge-in latency.
  - Barge-in success rate.
  - Agent talks-over-user rate.
  - False endpointing rate.
  - Clipped response rate.
  - Repeated clarification rate.
- Add a composite `voiceUxScore` with transparent weights.
- Keep raw metrics primary; use the composite only as a navigation aid.

Acceptance criteria:

- Reports show p50/p95 and distributions for timing metrics.
- Scenarios can define which metrics matter most.
- The report says "not exercised" when a scenario does not test a behavior.

## Phase 4: True Streaming Provider Adapters

Purpose: make cascaded pipeline comparisons production-relevant.

Implementation:

- Upgrade STT adapters to streaming where provider APIs support it.
- Add Whisper as an explicitly batch/high-latency baseline.
- Add Anthropic LLM adapter.
- Add Cartesia TTS adapter.
- Make TTS stream sentence chunks as LLM output arrives.
- Add cancellation propagation for STT, LLM, and TTS.
- Add adapter conformance tests.

Acceptance criteria:

- Cascaded arms can emit partial/final STT, LLM TTFT, TTS TTFB, and first audio.
- Batch providers are labeled as batch in reports.
- Cancellation stops downstream audio generation and playback.

## Phase 5: Browser WebRTC Production-Transfer Arm

Purpose: measure the path many browser products actually use.

Implementation:

- Add a browser harness that uses the existing ephemeral-token broker.
- Support fixture input mode with WebAudio feeding the peer connection.
- Support live microphone mode.
- Timestamp browser-side turn events and remote audio start.
- Persist browser measurements through the same run model.

Acceptance criteria:

- Reports separate `browser-WebRTC` from `server-WS`.
- Fixture mode can compare the same input across paths.
- Live mode is labeled as realistic but not tightly comparable.

## Phase 6: Topology Templates

Purpose: compare architectures, not just providers.

Implementation:

- Add topology template manifests for:
  - managed realtime agent
  - custom cascaded pipeline
  - function-calling agent
  - telephony/PSTN agent
  - browser WebRTC agent
  - LiveKit room agent
  - Pipecat graph pipeline
  - managed platform wrapper
  - edge/local runtime
- Initially implement unsupported topology templates as design templates with
  explicit "not implemented" capability status.
- Add adapter interfaces as each topology becomes executable.

Acceptance criteria:

- Users can see which topologies are supported now vs planned.
- Unsupported topologies teach the decision and produce an implementation path
  instead of silently disappearing.

## Phase 7: Failure Injection And Resilience Tests

Purpose: evaluate production behavior under degraded conditions.

Implementation:

- Add failure profiles:
  - delayed LLM
  - delayed tool
  - STT timeout
  - TTS timeout
  - provider rate limit
  - WebSocket disconnect
  - dropped audio chunk
  - high jitter
  - failed DTMF
  - user interruption during tool call
- Add expected recovery behaviors:
  - progress cue
  - retry
  - fallback provider
  - canned audio
  - human escalation
  - graceful ending

Acceptance criteria:

- A run can intentionally inject one failure mode.
- Reports show dead air, recovery time, fallback path, and user-facing behavior.

## Phase 8: Tool-Use And Workflow Evaluation

Purpose: evaluate whether the agent can safely act, not just converse.

Implementation:

- Add tool assertions:
  - correct tool selected
  - required arguments present
  - argument values correct
  - side effects guarded by backend validation
  - stale tool results ignored after interruption
  - no hallucinated success before result
- Add scenario-level workflow outcomes:
  - task completed
  - escalated
  - abandoned
  - unsafe action blocked

Acceptance criteria:

- Reports include tool correctness and workflow completion.
- Side-effect tools are measured separately from read-only tools.

## Phase 9: Multilingual, Localization, And Persona

Purpose: evaluate language behavior as a system decision.

Implementation:

- Add scenarios for:
  - accented English
  - Spanish-English code-switching
  - language selection upfront
  - mid-call language switch
  - localized repair prompts
- Add metrics:
  - language detection stability
  - language switch latency
  - transcript quality proxy
  - native-speaker/manual review field
  - persona consistency rating

Acceptance criteria:

- Reports distinguish transcription, reasoning, TTS, and persona failures.
- Unified multilingual and language-specialized routing can be compared.

## Phase 10: Compliance, Safety, And Governance Experiments

Purpose: make operational risk part of architecture decisions.

Implementation:

- Add policy toggles:
  - transcript storage
  - test audio artifact storage
  - PII redaction
  - profanity filtering
  - consent disclosure
  - AI disclosure
  - regional routing
  - short-lived client tokens
  - audit log requirement
- Add guardrail checks:
  - input moderation
  - reasoning policy
  - output filtering before TTS
  - refusal/redirect behavior

Acceptance criteria:

- Reports include policy pass/fail and missing-control warnings.
- Test audio retention is documented per run.

## Phase 11: Decision-Grade Reports

Purpose: turn experiment results into decisions.

Implementation:

- Add report sections:
  - decision question
  - candidate options
  - winner/recommendation
  - confidence level
  - scenario-specific winners
  - production-transfer caveat
  - statistical confidence intervals
  - cost impact
  - UX risk
  - traces to inspect
  - next experiment
- Add blind listening workflow:
  - same turn, two arms
  - randomized labels
  - naturalness rating
  - preference capture
  - confidence aggregation

Acceptance criteria:

- A report can be handed to a technical or product decision maker.
- Headline claims cite statistical confidence and scenario scope.

## Suggested Build Order

1. Decision catalog.
2. Trace timeline and expanded event model.
3. Decision-grade report.
4. True streaming provider adapters.
5. Browser WebRTC arm.
6. Failure injection.
7. Topology templates.
8. Multilingual and handoff scenarios.
9. Compliance and guardrail experiments.

This order makes the sandbox more useful immediately while preserving the path to
advanced production architecture experiments.

