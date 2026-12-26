import twilio from 'twilio';
import { config } from '../config.js';

const real = (v?: string) => Boolean(v?.trim() && !/your[-_]|xxx|example/i.test(v));
export const twilioConfigured =
  real(config.TWILIO_ACCOUNT_SID) && real(config.TWILIO_AUTH_TOKEN) && real(config.TWILIO_PHONE_NUMBER);

let client: ReturnType<typeof twilio> | null = null;
function twilioClient() {
  if (!twilioConfigured) {
    throw new Error('Phone calls need TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_PHONE_NUMBER. Live avatars and replay do not.');
  }
  client ??= twilio(config.TWILIO_ACCOUNT_SID, config.TWILIO_AUTH_TOKEN);
  return client;
}
function fromNumber(): string {
  twilioClient();
  return config.TWILIO_PHONE_NUMBER as string;
}

export interface PlaceCallOpts {
  to: string; // E.164
  attemptId: string;
}

/** Place an outbound call. Twilio will hit /twilio/voice/answered when picked up. */
export async function placeCall(opts: PlaceCallOpts): Promise<{ sid: string }> {
  const url = `${config.PUBLIC_BASE_URL}/twilio/voice/answered?attemptId=${opts.attemptId}`;
  const statusCallback = `${config.PUBLIC_BASE_URL}/twilio/voice/status?attemptId=${opts.attemptId}`;
  const call = await twilioClient().calls.create({
    to: opts.to,
    from: fromNumber(),
    url,
    statusCallback,
    statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
    statusCallbackMethod: 'POST',
    machineDetection: 'Enable',
  });
  return { sid: call.sid };
}

export async function placeNotificationCall(opts: { to: string; taskId: string }): Promise<{ sid: string }> {
  const url = `${config.PUBLIC_BASE_URL}/twilio/voice/notify?taskId=${opts.taskId}`;
  const call = await twilioClient().calls.create({
    to: opts.to,
    from: fromNumber(),
    url,
    method: 'POST',
  });
  return { sid: call.sid };
}

export async function cancelCall(callSid: string): Promise<void> {
  await twilioClient().calls(callSid).update({ status: 'completed' });
}

export interface SendSmsOpts {
  to: string; // E.164
  body: string;
}

export async function sendSms(opts: SendSmsOpts): Promise<{ sid: string }> {
  const message = await twilioClient().messages.create({
    to: opts.to,
    from: fromNumber(),
    body: opts.body,
    statusCallback: `${config.PUBLIC_BASE_URL}/twilio/sms/status`,
  });
  return { sid: message.sid };
}

/**
 * Build TwiML that connects the call to our Media Stream WebSocket.
 * Used in the /twilio/voice/answered handler.
 */
export function bridgeToMediaStream(attemptId: string): string {
  const wssUrl = config.PUBLIC_BASE_URL.replace(/^http/, 'ws') + `/twilio/media-stream/${attemptId}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${wssUrl}" />
  </Connect>
</Response>`;
}

export function bridgeOrchestratorToMediaStream(conversationId: string): string {
  const wssUrl =
    config.PUBLIC_BASE_URL.replace(/^http/, 'ws') +
    `/twilio/orchestrator-stream/${encodeURIComponent(conversationId)}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${wssUrl}" />
  </Connect>
</Response>`;
}

/**
 * Fallback DTMF path for calls without an active MediaBridge transport.
 * MediaBridge normally sends in-band tones to preserve the live AI session.
 */
export async function sendDtmfDigits(callSid: string, digits: string): Promise<void> {
  await twilioClient().calls(callSid).update({
    twiml: `<Response><Play digits="${digits}"/></Response>`,
  });
}
