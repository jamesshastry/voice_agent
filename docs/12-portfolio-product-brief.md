# Voice Agent Experimentation Sandbox

## Product Brief

Voice Agent Experimentation Sandbox is a developer-facing platform for evaluating voice-agent architecture decisions before committing to a production build. It helps teams compare speech-to-speech, cascaded STT/LLM/TTS, provider choices, runtime paths, turn-taking behavior, tool use, latency, cost, and voice naturalness using repeatable experiments.

The project started as a personal voice concierge that could coordinate with people and businesses by phone or SMS. It evolved into a reusable experimentation environment for answering a broader question: which voice-agent architecture should a team trust for a specific workflow?

## Problem

Voice agents are difficult to evaluate from demos alone. A prototype can sound impressive in one conversation but fail under realistic conditions: awkward latency, early interruption, poor barge-in behavior, brittle tool calls, unclear provider tradeoffs, or poor production transfer from server tests to browser or phone deployments.

Teams need a way to test these decisions systematically:

- Should the agent use a realtime speech-to-speech model or a cascaded STT/LLM/TTS pipeline?
- Is a more natural TTS voice worth additional latency or cost?
- Which VAD/turn-taking setting is fast without cutting users off?
- Do replay results transfer to browser WebRTC or phone calls?
- Can the agent safely call tools, capture structured results, and recover from failures?

## Solution

The sandbox provides a shared backend for CLI and web experiments. Users select a decision template, run replay experiments against scenario fixtures, compare candidate arms, inspect per-turn traces, and review generated reports.

The current product supports:

- Decision-driven experiment templates for basic and advanced voice-agent choices.
- Replay experiments using scenario fixtures and generated WAV audio.
- Comparable experiment arms through a shared `VoiceBrain` interface.
- Server-side speech-to-speech and cascaded pipeline baselines.
- Scenario-scoped latency reports with reproducible confidence intervals.
- Web UI for starting runs, inspecting metrics, reviewing traces, and voting on audio clips.
- Run status/error tracking so failed experiments are visible instead of silently ignored.

## Target Users

- Developers evaluating voice-agent libraries and providers.
- Product and engineering leaders deciding whether to build custom or use a managed platform.
- Designers and researchers evaluating voice UX, naturalness, interruption handling, and trust.
- Teams planning production voice workflows for coaching, scheduling, intake, support, or outreach.

## Key Product Decisions

### Decision-First Workflow

Experiments are organized around decisions rather than raw benchmark matrices. A user can start from questions like “S2S vs cascaded?” or “voice quality vs latency?” and the system pre-fills relevant arms, scenarios, sample sizes, trusted metrics, and report guidance.

### Same Backend, Two Entrypoints

The CLI and web UI use the same experiment service and manifest model. This keeps quick developer workflows and visual product workflows equivalent.

### Scenario-Scoped Reporting

Latency comparisons are grouped by scenario and runtime path. This avoids misleading aggregate claims across unrelated workflows.

### Inspectable Traces

Each turn stores raw metric events and derived latency spans. The web UI exposes a trace viewer so users can diagnose why an arm won or lost.

### Explicit Production Caveats

The sandbox distinguishes replay, server WebSocket, browser WebRTC, and planned vendor/telephony paths. Results are labeled by measurement path so users do not overgeneralize from the wrong runtime.

## Technical Architecture

The repo is a TypeScript monorepo:

- `apps/server`: Fastify API, Prisma/Postgres, Twilio integration, OpenAI Realtime, experiment runner.
- `apps/web`: Vite/React interface built with ASTRYX components.
- `fixtures`: scenario manifests and replay audio.
- `docs`: product, architecture, deployment, and sandbox design plans.

Core modules:

- `VoiceBrain`: shared runtime interface for comparable experiment arms.
- `ExperimentManifest`: records decision template, arms, scenarios, sample size, and matrix.
- `DecisionTemplate`: defines the decision question, default arms, trusted metrics, tradeoffs, and report guidance.
- `MetricsCollector`: normalizes latency and behavior events.
- `runReplay`: executes fixture-based replay and stores turn metrics.
- `report`: generates scenario-scoped markdown and HTML summaries.

## Design System

The web interface uses ASTRYX with a restrained operational-tool design language. The UI prioritizes dense, scannable workflows over marketing-style layouts:

- run creation
- decision selection
- run status
- metric tables
- trace inspection
- audio comparison

The interface is designed for repeated technical evaluation rather than one-off demo consumption.

## Current Capabilities

- Postgres-backed experiment persistence.
- Replay scenario library.
- Synthetic fixture generation for local development.
- Decision templates for basic and advanced voice-agent choices.
- CLI experiment execution.
- Web experiment execution.
- Run status and error visibility.
- Scenario-scoped reports.
- Seeded statistics for reproducible confidence intervals.
- Audio clip playback for experiment outputs.
- Per-turn event trace viewer.

## Roadmap

Near-term:

- True streaming Deepgram/OpenAI STT adapters.
- Sentence-chunked streaming TTS.
- Cancellation propagation across STT, LLM, and TTS.
- Browser WebRTC measurement arm.
- Decision-grade report recommendations.

Mid-term:

- Failure injection for delayed tools, provider timeouts, dropped audio, and reconnects.
- VAQI-style voice UX score covering latency, missed responses, interruptions, and false endpointing.
- Multilingual/code-switching experiments.
- Human handoff and agent-assist scenarios.
- Compliance and guardrail decision templates.

Long-term:

- Runtime topology comparisons for LiveKit, Pipecat, Vapi/Retell, telephony, and edge/local agents.
- Rich dashboard charts and trace playback.
- Provider adapter conformance tests.
- Production observability integrations.

## My Role

I designed and implemented the product direction, system architecture, experimentation model, documentation, and web interface. Key contributions included:

- Reframing the app from a single voice concierge into a reusable voice-agent experimentation sandbox.
- Designing the decision-template model for basic and advanced architecture decisions.
- Implementing shared CLI/web experiment execution.
- Building run persistence, status tracking, fixture validation, and trace inspection.
- Adding portfolio-quality documentation for newcomers and experienced voice-agent developers.
- Hardening the experiment runner to avoid misleading results from missing fixtures, unscoped comparisons, and non-reproducible statistics.

## Portfolio Summary

Voice Agent Experimentation Sandbox is a practical tool for making voice-agent architecture decisions with evidence. It combines product thinking, voice UX evaluation, backend orchestration, provider abstraction, statistical reporting, and a developer-focused web interface into one system.

The project demonstrates how to move beyond impressive demos toward repeatable, decision-grade evaluation of real-time AI systems.

