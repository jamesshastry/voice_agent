/**
 * Person-target outreach behavior.
 * - Voice call first; if no answer → voicemail + SMS, retry in 2h.
 * - SMS replies are parsed via GPT-4 into Response payloads.
 *
 * Policy is kept separate from the dispatcher so retry behavior stays explicit.
 */

export const PERSON_RETRY_POLICY = {
  maxAttempts: 3,
  backoffMs: 2 * 60 * 60 * 1000, // 2 hours
  voicemailAfterMissNumber: 1,
  smsAfterMissNumber: 1,
} as const;
