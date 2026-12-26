# Deployment without Fly

LiveKit runs the call. Something still has to serve tokens, the shared brain,
results, and replay, but that work answers requests and doesn't wait around.
Vercel can do it, so Fly is now an option rather than a need.

## The shape

1. **Vercel Services**, one project from the repository root. The checked-in
   `vercel.json` routes `/api` and `/healthz` to the `server` service in `apps/server` and everything else to
   `apps/web`. Don't import the container that the import screen detects; it's
   the old Fly image and it duplicates the API.
2. **Neon Postgres** for calls, ratings, and replay runs.
3. **LiveKit Cloud** for `apps/voice-worker`, because that process registers
   itself and waits for rooms.

Phone tasks are the exception. Twilio media streams and retry timers want an
always-on server, so the code only starts those workers outside Vercel.

## Vercel settings

Keep Services, keep the root at `./`, and turn on Deployment Protection
before you share the link. There's no login, and anyone who can open the page
can spend provider minutes inside the caps.

Add these variables to the Vercel project:

- `DATABASE_URL`, `OPENAI_API_KEY`, `OPENAI_TEXT_MODEL`
- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
- `LIVE_LLM_SECRET`, or the older `VOICE_LLM_SECRET`
- `ANAM_API_KEY`, `ANAM_AVATAR_ID`, `ELEVEN_API_KEY`, `ELEVENLABS_VOICE_ID`
- `ANTHROPIC_API_KEY` for replay
- `SEED_USER_NAME`, `SEED_USER_PHONE_E164`, `PUBLIC_BASE_URL`
- Any live limits you want to change from their defaults

The web app needs no `VITE_API_BASE_URL` in this shape. It calls `/api` on its
own domain, which is also why no provider key reaches the browser.

## Worker

Deploy `apps/voice-worker` with the LiveKit CLI. Set `LIVE_API_URL` to the
Vercel address, keep `LIVE_AVATAR_AGENT_NAME=voice-agent-sandbox`, and set
`LIVE_AVATAR_WORKER_REGION` on the API to the region LiveKit chose.

If Deployment Protection is on, give the worker
`VERCEL_PROTECTION_BYPASS` from Vercel's protection settings. Without it, the
worker can't reach the shared brain or save its metrics.
