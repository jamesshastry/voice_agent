# Live avatar experiments

Written 2026-12-25. This is a build brief, not a design sketch. It adds live video
agents to the sandbox, so a person can talk to Anam, LemonSlice and their rivals
under one roof and leave with evidence instead of impressions.

Read `09-sandbox-design-plan.md` first. Its rules still hold here: name the decision,
label the production path, and show why an arm won.

## The decision this serves

Which avatar provider should carry a real person's face in a live conversation, at
low volume, when the brain and voice are already ours?

That last clause matters. Replay can't answer it. A face only fails in ways you see
live: lip sync drifting, a blink that repeats, a mouth that keeps moving after an
interruption, a first frame that arrives two seconds after the voice. So these arms
run in `live` mode, which `ExperimentManifest` already allows and nothing uses yet.

Keep the brain fixed across arms. If the model, the prompt or the voice changes with
the provider, the result says nothing about faces.

## What production taught us

chaijai.com runs this stack today, and these came from real calls. Treat them as
requirements, because each one wasted time once.

1. **The browser must never hold a provider token that can script the avatar.** Anam's
   client mode hands one over, and a visitor can make the face say anything and record
   it. Server-side only, with a microphone-only room token and data publishing off.
2. **Start the avatar before the session.** LiveKit warns that the avatar replaces the
   session's audio output. Starting it second can lose speech that was already queued.
   We saw an opener billed for its first clause only.
3. **The agent is rarely the slow part.** First token came in 0.44 to 0.83 seconds,
   while people felt a much longer wait. Turn detection and speech startup own the
   rest, so measure them apart or you'll blame the face for the endpointing.
4. **Cloned voices race.** ElevenLabs Flash at speed 1.0 ran sentences together. Speed
   0.88 plus a 0.35 second break between sentences fixed it. There's no bass control;
   similarity and style are as close as settings get.
5. **Domains get spelled out.** "Simuland.ai" came back letter by letter. Speech text
   needs its own respellings, separate from the transcript.
6. **Turns split.** A person pausing mid-thought produced two answers to one question.
   Count that as a metric, because a face talking over you feels worse than audio doing it.
7. **Caps must fail closed and count atomically.** A slow database once counted a call
   and then timed out before charging it, so the visitor lost a call to a timeout.
8. **Recording is a choice, not a default.** LiveKit observability stays off until a
   person opts in. The same goes for every provider here.

## Shape of the build

One worker, many faces. Do not write a worker per provider.

```
apps/server/src/voice/live/
  session.ts        room tokens, caps, dispatch metadata
  worker.ts         LiveKit agent: STT -> brain -> TTS -> avatar
  avatars/
    index.ts        registry: id -> { configured(env), start(session, ctx, arm) }
    anam.ts
    lemonslice.ts
    beyondPresence.ts
    tavus.ts
    none.ts         voice only, the control arm
  speech.ts         respellings and sentence breaks, pure and tested
  trace.ts          turn events -> MetricEvent[]
```

The control arm matters more than it sounds. A voice-only arm tells you what the face
costs in delay, and it gives listening votes something honest to compare against.

Arms extend `ArmConfig` rather than replacing it:

```ts
architecture: 'live-avatar'
path: 'browser-WebRTC'
avatar?: string        // 'anam' | 'lemonslice' | 'bey' | 'tavus' | 'none'
avatarId?: string      // provider face id, from env, never from the browser
ttsSpeed?: number
endpointing?: { minDelayMs: number; maxDelayMs: number }
sessionLimitSeconds?: number
```

`isArmConfigured` gains the provider keys. Missing keys skip the arm and say so in the
report, the way replay already behaves.

## Providers, in the order to build them

LiveKit lists 16 avatar plugins. Only the Node ones fit this repo without a Python
worker, which rules out the cheapest device-rendered options for now.

| Provider | Why it's here | Entry price | Call length |
|---|---|---|---|
| Anam | The production baseline | Free 30 min, Starter $12 for 50 | 5 min, 10 on Explorer |
| LemonSlice | Long calls for little money | $8 for 41 min, then $0.22/min | 30 min |
| Beyond Presence | Cheap speech-to-video | Free 50 min, Build €15 | Check at signup |
| Tavus | The quality reference, and pricey | $22 for 60 min, no overage | 10 min |
| None | The control | Nothing | Ours to set |

Prices were read on 2026-12-25. Put them in `pricing.ts` with that date, because they
move. Later, if cost becomes the question, Spatius and bitHuman render on the device
for a cent or two a minute. They need Python, so that's its own decision.

Use each provider's own clone of the same person, made from the same recording. Note
in the manifest how long the source recording was. A provider given ten minutes will
beat one given thirty seconds for reasons that have nothing to do with the provider.

## Metrics

Reuse `MetricEvent` and `ExperimentTurnMetric`. Add these names, and derive them in
`metrics.ts` rather than in the worker.

Timing, per turn:

- `turn_end` to `llm_first_token`, to `tts_first_audio`, to `avatar_first_frame`.
- `avatar_join_ms`: dispatch to the avatar publishing video. This is the dead air a
  person stares at, and it differs a lot by provider.
- `lip_sync_offset_ms`: audio start against mouth movement, sampled per turn. Estimate
  it from the provider's playback events where they exist, and label it an estimate.
- `barge_in_stop_ms`: the person starts talking to the face going quiet and still.

Behaviour, per session:

- Split turns, false endpointing, interruptions that failed, reconnects, and whether
  the session ended on its limit, the person's choice, or an error.
- Idle behaviour: does the face breathe and blink, or freeze? Record a human rating,
  because no number here is honest.

Cost, per session: provider minutes billed, speech characters, speech recognition
minutes, model tokens, and the total. Read billed minutes back from the provider where
the API allows it. Our own arithmetic said one thing and ElevenLabs said another,
because Flash bills a fraction of a character.

Quality stays human. Extend `ListeningVote` with a `kind` so a vote can be about the
voice, the face, or the whole call. Blind the provider name until the vote is cast.
Expect disagreement, and keep the raw votes.

## The live screen

One page, `/experiments/live`, built with ASTRYX like the rest of the console.

- Pick a decision template, then an arm, then talk. Never run two faces at once, since
  nobody can judge a conversation they aren't having.
- Show a script for the person to follow loosely: an opening question, an interruption,
  a long pause, a name that's hard to say, and a question the agent can't answer.
  Free conversation feels natural and compares badly.
- Show the timer, the running cost, and the session limit before the call starts.
- After the call, ask for the rating immediately, while it's still true. Then show the
  next arm with the same script.
- Keep the transcript and the metrics. Keep audio or video only when the person ticks a
  box for that session, and let them delete it.

Accessibility isn't optional here. Captions on by default, a text path that works
without a microphone, and no meaning carried by colour alone in the results.

## Safety and money

- Server-side keys only. The browser gets a short-lived room token that can publish a
  microphone and nothing else.
- A hard monthly budget per provider, reserved before dispatch at worst-case cost and
  settled after. Refuse the call when the database can't answer.
- A session limit the worker enforces itself, with a spoken goodbye first. The browser
  countdown is a courtesy, not a control.
- One call at a time per person, and a daily cap. Testing burns minutes faster than
  visitors do, which we proved in an evening.
- Disclosure in the first sentence, every time: this is an AI avatar with a cloned
  voice. No arm gets to skip it for a cleaner measurement.
- Never clone anyone but the account holder, and keep the consent recording with the
  provider's paperwork.

## Phases

1. **One face, live.** Anam plus the control arm, the live screen, timing metrics, and a
   rating after each call. Done when a person can hold two calls and the report compares them.
2. **Rivals.** LemonSlice, then Beyond Presence. Same script, same brain, blind votes.
3. **Decisions.** Templates in `decisionCatalog.ts`: "Which face at low volume?",
   "Is a face worth its delay?", "How long should a call be?". Reports name the winner
   and the reason.
4. **Harder conditions.** Interruption, background noise, a slow tool, a provider that
   drops mid-call. Failure behaviour is where providers separate.

## Acceptance

- A person can talk to at least two providers and the control without touching code.
- Every session leaves timing, behaviour, cost and a human rating, or says why it didn't.
- Missing keys skip arms with a plain reason. Nothing fails silently.
- No provider token reaches the browser, checked by a test.
- The report answers the decision in plain English, with the numbers behind it.
- `npm run typecheck` and `npm run build` pass, and the pure helpers have offline tests.

## Open questions for James

- Whose face, and how long a source recording? Yours is the obvious pick, and it's
  already cloned twice.
- Is Tavus worth $22 for a reference point, or do three providers settle it?
- Should ratings stay yours alone, or should a few other people vote? Likeness is the
  one thing you can't judge about yourself.

## Adversarial review, 2026-12-25

Read this before building. Several lines above don't survive contact with the code,
and the fixes here win where they disagree.

### Things that would have broken it

1. **There's no login.** `_helpers.ts` returns the seeded user, so an endpoint that
   dispatches a paid avatar would be open to anyone who finds the URL. Caps don't fix
   that; they only decide how much a stranger can spend. Superseded below: there's no login by design,
   so the docs and the caps carry that weight.
2. **The worker has nowhere to run.** This repo deploys one Fastify app on Fly in `sjc`,
   and a LiveKit agent is a second long-lived process that registers itself and waits
   for jobs. Decide first: a second Fly process, LiveKit Cloud hosting, or local only.
   The answer changes latency, so the manifest must record it.
3. **A run isn't a session.** `ExperimentRun` holds a manifest and turns, with nothing
   that says who talked, when, in what order, or whether they finished. Add
   `LiveSession` (run, arm, participant, order, started, ended, end reason, cost,
   rating) and hang turns off it. Without that, order effects are invisible.
4. **Tavus breaks the fixed-brain rule.** Its managed path runs its own model and voice,
   so it isn't comparable on faces. Either use a mode that takes our audio, or label it
   a whole-stack arm and keep it out of the face ranking.
5. **Clocks don't agree.** The browser, worker and provider each stamp time. Durations
   inside one clock are fine; subtracting across them invents precision. Say which clock
   every metric came from, and never report a cross-clock difference as milliseconds.

### Measurements that were wishful

- **Lip sync can't be estimated from playback events.** Those say when audio started,
  not when a mouth moved. Either measure it from recorded video with consent, or drop
  the number and keep a human rating. A made-up metric is worse than none.
- **Billed minutes arrive late.** ElevenLabs usage lagged a minute behind a session we
  watched. Settle cost in a later job, and show "pending" until it lands.
- **Idle behaviour needs a prompt, not a rating field.** The script must include a
  deliberate silence, or nobody will ever see the face waiting.

### Method problems

- **One person isn't a sample.** James rating his own likeness is the weakest evidence
  in the whole system. Say the sample size on every report, and don't let a template
  claim a winner below three people or five sessions an arm.
- **Blinding leaks.** Providers look different enough that a second session isn't blind.
  Randomise order, record it, and treat first impressions and repeat ratings apart.
- **The script won't be followed.** Record what was actually said and flag sessions that
  skipped the interruption or the pause, rather than assuming the script happened.
- **Network and time of day are confounds.** Run arms back to back from one place, note
  the connection, and repeat on another day before believing a latency gap under 300ms.
- **The control arm isn't neutral.** Voice only feels faster partly because there's no
  face to disappoint. Report it as a floor for delay, not as a rival product.

### Smaller corrections

- `isArmConfigured` returns false for `browser-webrtc` today, so live arms need their
  own path rather than a new value in the same filter.
- `ListeningVote` is pairwise with a winner. A rating after a call isn't a vote between
  two arms, so keep ratings on the session and leave votes for head-to-head.
- The brain needs an endpoint. This repo has `CascadedVoiceBrain`, but a LiveKit worker
  wants an OpenAI-shaped chat endpoint. Reuse the brain behind one, and test that the
  same prompt and tools reach every arm.
- Provider clones differ in source material and training time. Record both, and don't
  rank faces across different source recordings.
- Phase 1 is too big. Split it: worker hosting and the setup screen first, then one face, then the
  rating and report. A phase that ends with a call that works beats one that ends with
  three half-wired providers.

### What I'd cut

Failure injection, multilingual routing and enterprise controls don't belong in the
first version of this. The decision is which face to buy at low volume. Everything that
doesn't change that answer can wait until someone asks a harder question.

## Correction: open source, self-hosted, no code changes

James clarified the audience on 2026-12-25, and it changes several answers above.
People download this from GitHub, host it themselves on Vercel, add their own keys,
and run experiments. There is no login, and nobody should have to edit code to try a
provider. Where this section disagrees with earlier ones, this section wins.

### What "no code changes" requires

- Every provider is configuration. Keys come from environment variables, and the
  screen shows which providers are ready, which are missing a key, and where to get one.
  Adding LemonSlice to a deployment is pasting a key and redeploying.
- Face ids, voice ids, models, speed, session limits and budgets are settings with
  sensible defaults, not constants. Keep them in the database where a person would
  change them often, and in environment variables where they're secrets.
- A setup screen that checks itself: database reachable, worker registered, each
  provider key accepted, and one button that runs a ten-second test call. Most people
  will quit at the first silent failure, so failures need plain words and a next step.
- A deploy button and a short guide. If setup takes longer than the first experiment,
  the project has failed at its own purpose.

### Hosting, honestly

Vercel runs the web app and the API. It doesn't run a LiveKit agent, because that
process registers itself and waits for jobs, and serverless functions don't wait.
So the shape is two pieces, and the guide should say so plainly:

1. **Vercel** for the console, the API and Postgres.
2. **LiveKit Cloud** for the worker, deployed with their CLI. This is the default path,
   because it needs no server of your own.

Offer a local path too, where one command runs everything and the worker connects out.
That's how most people will try it first, and it shouldn't need a tunnel.

Note the region limit: LiveKit agent hosting offers us-east, eu-central and ap-south.
Someone in California will measure a cross-country hop they didn't choose, so the
report should name the worker region next to every latency number.

### No login, and what that costs

There's no account system, by design. The deployment belongs to whoever hosts it, and
they decide who can reach it. That means the docs carry the responsibility the code
doesn't:

- Tell people to keep the deployment private, using Vercel's deployment protection or
  a local run. Anyone who can open the link can spend their provider minutes.
- Keep the caps anyway. A monthly budget per provider, a session limit the worker
  enforces, and a daily call cap protect an owner from their own testing as much as
  from strangers.
- Never send a provider key to the browser. That rule doesn't depend on who's hosting.
- Participants are names a person types, not accounts. That's enough to separate
  raters, and it keeps the barrier at zero.

### What the audience changes in the design

- **Costs must be visible before a call.** Someone trying this on a free plan should
  know a session may spend a dollar, and which provider will charge it.
- **Free plans are the real test.** Design the first experiment to fit inside free
  minutes, or most people will never finish it.
- **Results should travel.** Export a report as one file a person can attach to an
  issue, with versions, regions, settings and prices inside it. Comparisons across
  deployments are the point of open source, and they only work if the context travels.
- **Providers will be added by strangers.** Keep the avatar registry small and
  documented, with one provider as the worked example and a test they can copy.
- **Don't assume James's stack.** The brain, voice and speech recognition should be
  swappable settings too, and the defaults should be the cheapest path that works.
