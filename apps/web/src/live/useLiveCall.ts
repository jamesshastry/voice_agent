// One live call in the browser, following chaijai's useLiveKitVoice.
//
// The token can publish a microphone and nothing else, so this code can't
// script the face. Captions come from the agent's transcription stream, and
// the timings here all come from the browser clock.

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { RemoteTrack, Room } from 'livekit-client';
import { api, type LiveSessionStart } from '../api/client.js';

export type LiveCallStatus = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'ended' | 'error';
export interface LiveTurn {
  role: 'user' | 'assistant';
  text: string;
}

const AGENT_STATE: Record<string, LiveCallStatus> = {
  listening: 'listening',
  thinking: 'thinking',
  speaking: 'speaking',
  idle: 'listening',
};

export function useLiveCall(videoRef: RefObject<HTMLVideoElement | null>) {
  const [status, setStatus] = useState<LiveCallStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [transcript, setTranscript] = useState<LiveTurn[]>([]);
  const [muted, setMuted] = useState(false);
  const [call, setCall] = useState<LiveSessionStart | null>(null);

  const roomRef = useRef<Room | null>(null);
  const audioElsRef = useRef<HTMLMediaElement[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const segmentsRef = useRef<Map<string, LiveTurn>>(new Map());
  const metricsRef = useRef<Record<string, number>>({});
  const startedAtRef = useRef(0);
  const finishedRef = useRef(false);
  const callRef = useRef<LiveSessionStart | null>(null);
  const attemptRef = useRef(0);
  const agentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cleanup = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (agentTimerRef.current) clearTimeout(agentTimerRef.current);
    timerRef.current = null;
    agentTimerRef.current = null;
    for (const el of audioElsRef.current) el.remove();
    audioElsRef.current = [];
    const room = roomRef.current;
    roomRef.current = null;
    if (room) room.disconnect().catch(() => undefined);
  }, []);

  const finish = useCallback(
    (reason: 'person-left' | 'limit' | 'error') => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      attemptRef.current += 1;
      const current = callRef.current;
      if (current) {
        void api
          .endLiveSession(current.sessionId, {
            endReason: reason,
            transcript: [...segmentsRef.current.values()].filter((turn) => turn.text.trim()),
            metrics: {
              ...metricsRef.current,
              durationMs: startedAtRef.current ? Date.now() - startedAtRef.current : 0,
            },
          })
          .catch(() => undefined);
      }
      cleanup();
      setRemainingSeconds(null);
      setStatus((current) => (current === 'error' ? current : 'ended'));
    },
    [cleanup],
  );

  const start = useCallback(
    async (armId: string, participant: string, testCall = false) => {
      if (roomRef.current) return;
      const attempt = ++attemptRef.current;
      const stale = () => attempt !== attemptRef.current;
      finishedRef.current = false;
      segmentsRef.current = new Map();
      metricsRef.current = {};
      startedAtRef.current = Date.now();
      setTranscript([]);
      callRef.current = null;
      setCall(null);
      setError(null);
      setStatus('connecting');

      try {
        const session = await api.startLiveSession({ armId, participant, testCall });
        if (stale()) { void api.endLiveSession(session.sessionId,{endReason:'person-left'}).catch(()=>undefined); return; }
        callRef.current = session;
        setCall(session);
        metricsRef.current.tokenMs = Date.now() - startedAtRef.current;

        const { Room, RoomEvent, Track } = await import('livekit-client');
        if (stale()) return;
        const room = new Room({ adaptiveStream: true });
        roomRef.current = room;
        let micTrackSid: string | undefined;

        room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
          if (stale() || roomRef.current !== room) return;
          if (agentTimerRef.current) clearTimeout(agentTimerRef.current);
          if (track.kind === Track.Kind.Video) {
            metricsRef.current.videoTrackMs ??= Date.now() - startedAtRef.current;
            if (videoRef.current) {
              track.attach(videoRef.current);
              const video = videoRef.current as HTMLVideoElement & { requestVideoFrameCallback?: (cb:()=>void)=>void };
              if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(()=>{ metricsRef.current.firstVideoMs ??= Date.now()-startedAtRef.current; });
              else video.addEventListener('playing',()=>{ metricsRef.current.firstVideoMs ??= Date.now()-startedAtRef.current; },{once:true});
            }
          } else if (track.kind === Track.Kind.Audio) {
            metricsRef.current.audioTrackMs ??= Date.now() - startedAtRef.current;
            const el = track.attach();
            el.addEventListener('playing',()=>{ metricsRef.current.firstAudioMs ??= Date.now()-startedAtRef.current; },{once:true});
            el.style.display = 'none';
            document.body.appendChild(el);
            audioElsRef.current.push(el);
          }
          setStatus((current) => (current === 'connecting' ? 'listening' : current));
        });
        room.on(RoomEvent.ParticipantAttributesChanged, (changed: Record<string, string>) => {
          if (stale() || roomRef.current !== room) return;
          const next = AGENT_STATE[changed['lk.agent.state'] ?? ''];
          if (next && !finishedRef.current) setStatus(next);
        });
        room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
          if (!room.canPlaybackAudio) room.startAudio().catch(() => undefined);
        });
        room.on(RoomEvent.Disconnected, () => {
          if (stale() || roomRef.current !== room) return;
          const elapsed = (Date.now() - startedAtRef.current) / 1000;
          finish(elapsed >= session.sessionSeconds - 5 ? 'limit' : 'person-left');
        });
        room.registerTextStreamHandler('lk.transcription', async (reader, participantInfo) => {
          if (stale() || roomRef.current !== room) return;
          const attrs = reader.info.attributes ?? {};
          const text = await reader.readAll();
          const id = attrs['lk.segment_id'] || reader.info.id;
          const isUser =
            (micTrackSid !== undefined && attrs['lk.transcribed_track_id'] === micTrackSid) ||
            participantInfo.identity === room.localParticipant.identity;
          const previous = segmentsRef.current.get(id);
          segmentsRef.current.set(id, {
            role: isUser ? 'user' : 'assistant',
            text: previous && !text ? previous.text : text.trim(),
          });
          setTranscript([...segmentsRef.current.values()].filter((turn) => turn.text.trim()));
        });

        await room.connect(session.serverUrl, session.participantToken);
        if (stale()) { await room.disconnect().catch(()=>undefined); return; }
        agentTimerRef.current = setTimeout(() => {
          setError('The worker did not join in 20 seconds. Check that it is running, then try again.');
          setStatus('error');
          finish('error');
        }, 20_000);
        metricsRef.current.connectedMs = Date.now() - startedAtRef.current;
        room.startAudio().catch(() => undefined);
        const publication = await room.localParticipant.setMicrophoneEnabled(true);
        if (stale()) { await room.disconnect().catch(()=>undefined); return; }
        micTrackSid = publication?.trackSid;

        // The worker enforces the limit. This countdown only informs.
        const endsAt = Date.now() + session.sessionSeconds * 1000;
        setRemainingSeconds(session.sessionSeconds);
        timerRef.current = setInterval(() => {
          const left = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
          setRemainingSeconds(left);
          if (left === 0 && timerRef.current) { clearInterval(timerRef.current); timerRef.current=setInterval(()=>finish('limit'),15000); }
        }, 1000);
      } catch (err) {
        setError(String(err));
        setStatus('error');
        finish('error');
      }
    },
    [finish, videoRef],
  );

  useEffect(
    () => () => { attemptRef.current += 1; finish('person-left'); cleanup(); },
    [cleanup, finish],
  );

  const toggleMute = async () => {
    const room = roomRef.current; if (!room) return;
    const next = !muted; await room.localParticipant.setMicrophoneEnabled(!next); setMuted(next);
  };
  return { status, error, remainingSeconds, transcript, call, start, muted, toggleMute, stop: () => finish('person-left') };
}
