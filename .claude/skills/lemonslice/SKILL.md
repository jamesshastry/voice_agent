---
name: lemonslice
description: "Use when building, debugging, or configuring a real-time
  interactive talking avatar with the LemonSlice API: creating avatar sessions,
  streaming TTS audio to get lip-synced video, integrating with LiveKit,
  Pipecat, Agora, Daily, or a raw WebSocket, swapping avatar images mid-call,
  embedding the no-code widget, or handling session lifecycle, timeouts, and ZDR
  settings. Also use when a user mentions LemonSlice, lemonslice.com, or the
  LemonSlice avatar plugin."
metadata:
  mintlify-proj: lemonslice
  version: "1.0"
---

## Product summary

LemonSlice is a real-time avatar API. You give it one reference image and a stream of speech audio, and it returns live, lip-synced video of that character over WebRTC (LiveKit or Daily) with no training step. Agents use it to add a talking face to a voice agent, change the avatar's look mid-call, or embed an avatar on a website. Primary docs: https://lemonslice.com/docs. API base: `https://lemonslice.com/api`. Authenticate every call with the `X-API-Key` header (keys at lemonslice.com/developers).

Key endpoints:
- `POST /liveai/sessions`: create a session (LiveKit, Pipecat/Daily, or WebSocket transport).
- `POST /liveai/sessions/{session_id}/control`: send control events such as `update-image`.
- `POST /liveai/agora/session/start` and stop: Agora Conversational AI avatar vendor.
- `GET` session list/detail, and `/liveai` hosted-session endpoints for the low-code Hosted pipeline.

## When to use

- The user wants a talking avatar, lip-synced character, or "face layer" on a LiveKit, Pipecat, Agora, Daily, or custom voice agent.
- The user asks to change an avatar's outfit, scene, or character during a live call.
- The user wants to embed an avatar on a website with minimal code (use the Widget, see below).
- The user is debugging an avatar that is black, silent, out of sync, stuttering, or leaving calls early.

Do not use this skill for generic video generation, offline avatar rendering, or voice-only TTS/LLM work.

## Quick reference

| Task | Action |
| --- | --- |
| Authenticate | Header `X-API-Key: $LEMONSLICE_API_KEY` |
| Avatar image | Exactly one of `agent_id`, `agent_image_url`, `agent_image_base64` |
| Image shape | 2x3 (368x560 px) is ideal; set `edit_image: true` to auto-reframe |
| Audio in (WebSocket) | Mono PCM16, base64, ~80–100 ms chunks, include `sampleRate` (16000 or 24000) |
| End a turn | Send `{"command":"audio_end"}` after the last audio chunk |
| Stop playback | `{"command":"interrupt"}` and drop unsent audio |
| Change image | POST control event `{"event":"update-image","image_url":...}` or `image_base64` (decoded <900 KB) |
| End session | WebSocket `{"command":"terminate"}`, or stop Agora/LiveKit session |
| Idle timeout | Default 60 s (`idle_timeout`); negative disables (avoid) |
| Model | Leave `model` null for flagship; options `cwm-1`, `cwm-1-lite`, `cartoon`, `flash`, `pro` |
| Aspect ratio | `2x3` default, also `9x16`, `1x1` |
| ZDR | `zdr_mode: true`, Enterprise only, else 403 |

Completion events to listen for: `image_change_complete`, `image_change_error` (LiveKit data topic `lemonslice`; Pipecat Daily app-message), and WebSocket `playback_finished` (fields `playback_position`, `interrupted`).

## Decision guidance

| When | Use |
| --- | --- |
| You own the voice agent and want full control | API integration: LiveKit plugin (`lemonslice.AvatarSession`), Pipecat (`LemonSliceTransport`), or Agora generic avatar vendor |
| Your TTS/stack is not a supported plugin | WebSocket transport (`websocket-livekit` or `websocket-daily`) |
| No frontend engineering, avatar in a website | Widget (`widget/overview`) |
| Fully hosted avatar and agent, you build only the call UI | Hosted pipeline (`hosted/overview`) |
| Standard stack, want the fastest working start | LiveKit starter `03-livekit-app-python` (Quickstart) |
| 24 kHz TTS output | Set `audio_sample_rate: 24000` to avoid resampling |
| Viewer-side stutter on weak networks | LiveKit: VP9 + `scalability_mode: L3T3_KEY` if `supportsVP9()`, else VP8 + `simulcast: true` |
| Avatar must not show a black screen | Gate the UI on the avatar's first rendered frame (`@lemonsliceai/avatar`), not on participant join |

## Workflow

1. Identify the transport and stack. Read `introduction/index` and the matching integration page (`livekit/index`, `pipecat/index`, `agora/index`, `websocket/index`).
2. Check the existing code for an `AvatarSession`, transport, or WebSocket client before adding one. Reuse session IDs rather than creating duplicates.
3. Choose the avatar image source. For a quick start, use a hosted `agent_image_url` with `edit_image: true`. Follow `prompting-guide/avatar-image-tips` if the user supplies a photo.
4. Set the session options deliberately: `agent_prompt` (affect only, e.g. "feel excited"), `idle_timeout`, `audio_sample_rate` matched to your TTS, and `response_done_timeout` if your TTS never sends an end-of-response event.
5. Wire the lifecycle: ringing UI until the first frame renders, active UI on avatar ready, inactive UI on avatar leaving or `startup_failure`/`daily_error`. Read `reference/production-checklist`.
6. Make changes. For mid-call looks, call the control endpoint on an existing session ID and handle the completion events.
7. Verify (see checklist), then test a real call.

## Common gotchas

- **Missing `audio_end`**: trailing audio is dropped and the avatar freezes between turns. Send it after every response.
- **Sample-rate mismatch**: sending audio at a rate other than the declared `sampleRate` or `audio_sample_rate` causes resampling or distortion. Match them end to end. Default is 16000; 24000 is passed through untouched.
- **Real-time pacing is not required**: send audio as fast as it is generated, not paced to playback. Pacing causes stutter.
- **Forgetting `interrupt`**: if the user talks over the avatar, send `interrupt` until `playback_finished` arrives, even if your TTS is done.
- **Sessions not terminated**: sessions bill until idle timeout or max duration. Always send `terminate`, stop the Agora session, or call `force-end` (Daily). Do not set `idle_timeout` negative in development.
- **Only one WebSocket client per session**.
- **`sync_streams` is set at room creation**: on LiveKit it only applies when the room is created, and it must be on every token that can create the room. Without it, lips drift on jittery networks.
- **Exactly one image source**: passing both `agent_id` and `agent_image_url` fails validation.
- **Image update is not a voice change**: `update-image` only changes visuals. Coordinate voice and personality changes in your own TTS and LLM config.
- **Latency is usually the LLM**, not video. Check LLM and tool-call time before blaming LemonSlice.
- **Don't expose secrets**: keep `LIVEKIT_API_SECRET` and `LEMONSLICE_API_KEY` server-side; mint short-lived LiveKit tokens in a backend route.
- **ZDR** requires Enterprise and the account flag; otherwise sessions return 403.
- **Agora `enable_string_uid`, `uid`, and the agent UID** must all be distinct and consistent with the Agora token.

## Verification checklist

- [ ] `X-API-Key` is read from the environment, not hard-coded.
- [ ] Exactly one avatar image source is set; image is 2x3 or `edit_image` is true.
- [ ] `audio_sample_rate` matches the TTS output rate and every WebSocket `sampleRate`.
- [ ] Every response ends with `audio_end` (WebSocket) or equivalent end-of-response handling.
- [ ] `interrupt` is sent on user barge-in, and queued audio is dropped.
- [ ] UI waits for avatar first-frame readiness and handles disconnect and error events.
- [ ] Every created session has a terminate/stop path on hang-up and on error.
- [ ] `idle_timeout` is left at its default or set to a deliberate positive value.
- [ ] A real end-to-end call was tested with video and audio playing and lips in sync.

## Resources

- Full page index with summaries: https://lemonslice.com/docs/llms.txt (full text: https://lemonslice.com/docs/llms-full.txt)
- Production checklist: https://lemonslice.com/docs/reference/production-checklist
- LiveKit integration: https://lemonslice.com/docs/livekit
- WebSocket integration: https://lemonslice.com/docs/websocket/index
- Avatar image tips: https://lemonslice.com/docs/prompting-guide/avatar-image-tips

---

> For additional documentation and navigation, see: https://lemonslice.com/docs/llms.txt