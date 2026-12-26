# Voice Agent Sandbox

## Overview

This is James's own product. It helps a team choose how to build a voice
agent before the team spends real time and money.

The tool tests voices, models, live faces, delay, and cost. It also asks how
a call feels, because a fast call can still feel wrong. One good demo does
not prove much. The tool saves each run and says when evidence is too thin.

The project began as a helper that could call people and businesses. That
work still exists, but it isn't the main product now. The main question is
simple: which setup should a team trust for a given job?

## Problem

Voice agents can sound great once and fail the next day. They may pause too
long or cut a person off. They may call the wrong tool. Worse, they may claim
they booked something when no tool result says so.

Provider demos make this hard to judge. Each demo uses its own script, voice,
and network path. A team can't tell whether the face, the brain, or simple
luck made one call feel better.

Small tests also mislead people. One fast turn can hide nineteen failures.
Two happy ratings can look like a winner. Recorded speech can rank setups in
a way that a live browser won't repeat.

## Solution

The sandbox gives every choice the same work to do. Replay sends recorded
turns through each setup in real time. Live calls let a real person talk to
one face at a time with the same brain, voice, and script.

Each run keeps its settings, timings, transcript, and failures. Reports show
what happened by scene, not just one grand score. When calls or ratings are
too few, the report refuses to name a winner.

This makes the tool useful before a build and during one. A team can start
with a buying question, run the smallest fair test, and see what to try next.

## Target Users

Developers use it to compare providers without building a new test rig each
time. Product leaders use it to see cost and risk before they commit.

Designers and researchers can judge interruptions, captions, waiting faces,
and trust. Teams that already run a voice agent can test a new model or face
against the setup they trust today.

## Product Decisions

### Start with the decision

Experiments begin with questions like "one model or three parts?" The tool
then fills in scenes, setups, and measures that fit that question. This keeps
people from collecting numbers that don't help them choose.

### Keep the brain and voice fixed

Anam, LemonSlice, and voice only share the prompt, model, voice, and script.
If those parts changed too, the result would not say much about the face.

Voice only is a floor for delay. It isn't a rival product. A face that feels
warm while it waits may still lose on time, so ratings sit beside timings.

### Use LiveKit for now

LiveKit hosts the rooms and the worker. That means less for a small team to
operate. Pipecat would help a team that wants open-source Python or its own
transport, but it would double the plumbing today.

The framework can become its own experiment later. Until then, another face
teaches us more than another way to wire the same face up.

### Make phone work optional

Twilio calls need an always-on server. Live avatars and replay don't. The
code now starts phone workers only when phone work is configured, so Fly is
an option rather than a need.

### Reserve money before a call

The server checks daily and monthly caps in one database transaction. It
reserves the worst cost before it gives the browser a token. If the database
stays quiet, no call starts.

Video gets five minutes. Audio gets fifteen. Text gets 100 messages. Idle
calls warn after 45 quiet seconds and hang up at one minute.

### Keep clocks apart

Browser timings and worker timings don't share a clock. The code never
subtracts one from the other. Replay arms do share a speech-end anchor,
because that test needs one fair starting line.

## Architecture

[![A person uses the protected web app and API on Vercel, joins a LiveKit room for live calls, and results stay in Neon Postgres.](assets/voice_agent-architecture.svg)](assets/voice_agent-architecture.svg)

The web app is React and Vite. The API is Fastify, and Vercel runs both as
services on one domain. The browser can publish a microphone and nothing
else. Provider keys and face IDs stay on the server or worker.

The worker runs on LiveKit Cloud because it must wait for rooms. It hears
speech, asks the API for a reply, speaks with the cloned voice, and starts
the selected face before the session. It sends its timings back when the
call ends.

Neon Postgres keeps users, tasks, replay runs, live calls, and ratings.
Prisma owns the schema. Vercel runs migrations before it builds the API.

Replay lives in the API code and also runs from the command line. Both paths
use the same runner and manifest. That matters because a quick local run and
a web run should mean the same thing.

Twilio sits outside the main path. With keys and an always-on host, it can
place calls and send texts. Without them, live avatars and replay still work.

## Design System

The web app uses ASTRYX components in a quiet, dense layout. It is a work
tool, not a landing page. People need to scan setup, caps, timings, and
ratings many times without hunting for them.

Plain words are part of the design. A missing key names the key. A thin
sample says no winner yet. Captions sit below the video, mute stays visible,
and text works when a microphone doesn't.

## Current Capabilities

- Live Anam and voice-only calls in production, with LemonSlice wired and
  waiting for a key and face source.
- Setup checks for the database, LiveKit, brain, worker, and voice.
- Hard caps, idle hangup, ratings, transcripts, timings, and exports.
- Text with the same brain, kept out of voice results.
- Replay in real time with one speech-end clock and visible failures.
- OpenAI and Anthropic brains, streamed speech, tools, and memory.
- Language, interruption, failure, tool, and policy checks.
- Lessons that say what each decision can and can't prove.
- Browser, server, and worker tests in CI.
- Optional phone and text tasks when Twilio is configured.

## Roadmap

First, add a LemonSlice key and have real people rate the faces. Another
face will teach us more now than another replay measure will.

Next, move live reply timing closer to what a person hears. It still stops
before the face and browser finish their part. Replay also needs richer
scenes, randomized run order, and votes that can challenge the timings.

Later, Beyond Presence, Tavus, Deepgram, and Cartesia can join when keys
exist. Pipecat belongs on the list only when the framework itself becomes
the question. Compliance and topology work should follow real demand.

## My Role

I set the product direction and built the system with coding agents. That
includes the experiment model, live worker, web app, reports, tests, and
deployment.

The hard part wasn't any one provider. It was making the results fair enough
that a team could spend money based on them. An adversarial review found a
hidden microphone race and several ways thin samples could name the wrong
winner, and those cases now live in the test suite.

## Portfolio Summary

This project shows product judgment as much as voice engineering. It refuses
easy claims, keeps failures in the count, and spends provider money only
inside hard caps.

The result is a deployed sandbox that can compare a face today and explain,
in plain words, why you shouldn't trust the answer yet.

Created: 2026-07-03
Last updated: 2026-12-26
