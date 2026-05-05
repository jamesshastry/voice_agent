/**
 * Business-target outreach behavior.
 * - Voice call only (no SMS — businesses don't reply to texts).
 * - No voicemail (we want a human; voicemail is dead-end for booking).
 * - On no-answer: retry during business hours window.
 *
 * v1 stub: most logic lives in OutreachDispatcher.
 */

export const BUSINESS_RETRY_POLICY = {
  maxAttempts: 3,
  backoffMs: 30 * 60 * 1000, // 30 minutes
  leaveVoicemail: false,
  sendSms: false,
} as const;
