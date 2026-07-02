import twilio from 'twilio';
import { config } from '../config.js';

export const twilioClient = twilio(config.TWILIO_ACCOUNT_SID, config.TWILIO_AUTH_TOKEN);

export interface PlaceCallOpts {
  to: string; // E.164
  attemptId: string;
}

/** Place an outbound call. Twilio will hit /twilio/voice/answered when picked up. */
export async function placeCall(opts: PlaceCallOpts): Promise<{ sid: string }> {
  const url = `${config.PUBLIC_BASE_URL}/twilio/voice/answered?attemptId=${opts.attemptId}`;
  const statusCallback = `${config.PUBLIC_BASE_URL}/twilio/voice/status?attemptId=${opts.attemptId}`;
  const call = await twilioClient.calls.create({
    to: opts.to,
    from: config.TWILIO_PHONE_NUMBER,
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
  const call = await twilioClient.calls.create({
    to: opts.to,
    from: config.TWILIO_PHONE_NUMBER,
    url,
    method: 'POST',
  });
  return { sid: call.sid };
}

export interface SendSmsOpts {
  to: string; // E.164
  body: string;
}

export async function sendSms(opts: SendSmsOpts): Promise<{ sid: string }> {
  const message = await twilioClient.messages.create({
    to: opts.to,
    from: config.TWILIO_PHONE_NUMBER,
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

/**
 * Inject DTMF digits into an in-progress call by updating its TwiML.
 * Note: this disconnects the active Stream temporarily — use sparingly.
 * v2 will switch to in-stream DTMF audio synthesis for seamless IVR navigation.
 */
export async function sendDtmfDigits(callSid: string, digits: string): Promise<void> {
  await twilioClient.calls(callSid).update({
    twiml: `<Response><Play digits="${digits}"/></Response>`,
  });
}
