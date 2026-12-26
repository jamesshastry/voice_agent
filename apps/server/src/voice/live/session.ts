// The browser's LiveKit room token, following chaijai's api/_shared/livekit.js.
//
// The browser can publish its microphone and nothing else. Data stays off,
// so it can't send text or tell the face what to say. No provider key or
// face id travels in the token either, because a browser can decode it.

import { randomBytes } from 'node:crypto';
import { AccessToken, RoomAgentDispatch, RoomConfiguration } from 'livekit-server-sdk';
import type { LiveArm, LiveSettings } from './settings.js';

export const LIVE_TOKEN_TTL_SECONDS = 120;
// The person, the worker, the face, and one spare.
export const LIVE_ROOM_MAX_PARTICIPANTS = 4;
// TrackSource.MICROPHONE from @livekit/protocol.
export const TRACK_SOURCE_MICROPHONE = 2;

/** Random names. Never put a person's name in a room or an identity. */
export function newLiveRoom(): { roomName: string; identity: string } {
  return {
    roomName: `live_${randomBytes(12).toString('hex')}`,
    identity: `person_${randomBytes(8).toString('hex')}`,
  };
}

export function participantGrant(roomName: string) {
  return {
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canPublishSources: [TRACK_SOURCE_MICROPHONE],
    canPublishData: false,
    canSubscribe: true,
    canUpdateOwnMetadata: false,
  };
}

/** What the worker learns from the dispatch. The browser can't change it. */
export function dispatchMetadata(input: {
  sessionId: string;
  arm: LiveArm;
  maxSessionSeconds: number;
}): { sessionId: string; arm: string; provider: string; maxSessionSeconds: number } {
  return {
    sessionId: input.sessionId,
    arm: input.arm.id,
    provider: input.arm.provider,
    maxSessionSeconds: input.maxSessionSeconds,
  };
}

export async function createLiveRoomToken(input: {
  settings: LiveSettings;
  roomName: string;
  identity: string;
  metadata: ReturnType<typeof dispatchMetadata>;
}): Promise<string> {
  const { settings, roomName, identity, metadata } = input;
  if (!settings.livekitApiKey || !settings.livekitApiSecret) {
    throw new Error('LiveKit is not configured.');
  }
  const token = new AccessToken(settings.livekitApiKey, settings.livekitApiSecret, {
    identity,
    name: 'Participant',
    ttl: LIVE_TOKEN_TTL_SECONDS,
  });
  token.addGrant(participantGrant(roomName));
  token.roomConfig = new RoomConfiguration({
    name: roomName,
    emptyTimeout: 30,
    departureTimeout: 10,
    maxParticipants: LIVE_ROOM_MAX_PARTICIPANTS,
    syncStreams: true,
    agents: [
      new RoomAgentDispatch({
        agentName: settings.agentName,
        metadata: JSON.stringify(metadata),
      }),
    ],
  });
  return token.toJwt();
}
