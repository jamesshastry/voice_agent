# Voice Agent Sandbox

## What this is

This tool helps a team choose how to build a voice agent.
It tests the choices before the team spends real time and money.

You can compare voices, models, live faces, delay, cost, and how a call feels.
One good demo does not prove much, so the tool saves each run and says when the
evidence is still too thin.

The project began as a helper that could call people and businesses.
It now serves a wider need: which setup should a team trust for a given job?

## The problem

Voice agents can sound great once and fail the next day.
They may pause too long, cut people off, call the wrong tool, or claim work
that never happened.

Teams need clear answers to simple questions:

- Should one model hear and speak, or should three parts share the job?
- Does a nicer voice cost too much time or money?
- Which face feels best in a real call?
- Do replay results still hold in a browser?
- Can the agent use tools safely and recover when a provider fails?

## How the system fits together

```mermaid
flowchart TD
    Person[Person in a browser] --> Web[Web app on Vercel]
    Web -->|tokens, results, text| API[Fastify API on Vercel]
    API --> DB[(Neon Postgres)]
    API --> Brain[Shared brain]
    Person <-->|voice and video| Room[LiveKit room]
    Room <--> Worker[LiveKit Cloud worker]
    Worker -->|speech, voice, face| Providers[Deepgram, ElevenLabs, Anam or LemonSlice]
    Worker -->|reply request and timings| API
    CLI[Command line] --> Replay[Replay runner in the API code]
    Replay --> Providers
    Replay --> DB
```

The web app and API answer requests, so Vercel can run both.
The worker waits for rooms, so LiveKit Cloud runs that process.
Neon keeps calls, ratings, replay runs, and timings.

## Choices we made

### One brain and one voice for every face

Anam, LemonSlice, and voice only share the prompt, model, voice, and script.
If those parts changed too, the result would not say much about the face.

### LiveKit, not Pipecat, for now

LiveKit hosts the rooms and worker, which means less to operate.
Pipecat would help a team that wants open-source Python or its own transport.
That is a fair experiment later, but it would double the plumbing today.

### No Fly and no required phone number

Phone work is the only part that needs an always-on server.
Twilio is optional now, so Fly is an option rather than a need.

### Caps before calls

The server reserves the worst cost before a call starts.
Video gets five minutes, audio gets fifteen, and text gets 100 messages.
Idle calls warn at 45 seconds and hang up at one minute.

### Honest numbers

Replay arms share one speech-end clock, and failures stay in the count.
Reports won't name a winner from a few calls or missing audio.
Browser and worker timings stay separate, because their clocks don't match.

## What works now

- Live Anam and voice-only calls, with LemonSlice ready for a key and face.
- Ratings, transcripts, timings, results, and one-file exports.
- Replay through the web and command line, with the same backend.
- Anthropic and OpenAI brains, streamed speech, tools, and memory.
- Language, interruption, failure, tool, and policy checks.
- Lessons that say what each result can and can't prove.
- Browser, server, and worker tests in CI.

## Limits

Live reply time still stops before the face and browser finish their part.
Replay clips keep stalls now, but recorded speech still isn't a real person.
LemonSlice, Beyond Presence, Tavus, Deepgram, and Cartesia need keys.

## Next

Add a LemonSlice key and have real people rate the faces.
After that, the best work is richer scenes and a timing point closer to what
a person hears. Pipecat belongs here only when the framework itself becomes
the question.

## My role

I set the product direction and built the system with coding agents.
That includes the experiment model, live worker, web app, reports, tests, and
deployment. The hard part wasn't any one provider. It was making the results
fair enough that a team could spend money based on them.
