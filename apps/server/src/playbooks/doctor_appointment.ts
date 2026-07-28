import { z } from 'zod';
import type { Playbook } from './types.js';
import OpenAI from 'openai';
import { config } from '../config.js';

const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

const taskParamsSchema = z.object({
  reasonForVisit: z.string().min(1),
  dateWindow: z.object({
    start: z.string(), // ISO date
    end: z.string(),
  }),
  timeOfDay: z.enum(['morning', 'afternoon', 'either']).default('either'),
  providerPreference: z.string().optional(),
  urgency: z.enum(['routine', 'soon', 'urgent']).default('routine'),
});

const targetParamsSchema = z.object({}).passthrough(); // single target; per-target params not needed

const responseSchema = z.object({
  booked: z.boolean(),
  slot: z.string().optional(), // ISO datetime
  providerName: z.string().optional(),
  confirmationNumber: z.string().optional(),
  failureReason: z.string().optional(),
  recommendedFollowUp: z.string().optional(),
  notes: z.string().optional(),
});

export const doctorAppointment: Playbook<
  typeof taskParamsSchema,
  typeof targetParamsSchema,
  typeof responseSchema
> = {
  kind: 'doctor_appointment',
  targetKind: 'business',
  taskParamsSchema,
  targetParamsSchema,
  responseSchema,
  defaultTimeoutMs: 4 * 60 * 60 * 1000, // 4 hours (business-hours window)
  outreachTools: ['record_response', 'send_dtmf', 'end_call'],
  needsCredentials: true,
  validateTargetCount(_params, count) {
    if (count !== 1) throw new Error('Doctor appointment tasks require exactly one business');
  },

  buildOutreachPrompt(ctx) {
    const params = ctx.taskParams as z.infer<typeof taskParamsSchema>;
    const cred = ctx.credentials ?? {};
    const ivrHint = ctx.target.ivrHints ? `\nIVR notes for this office: ${ctx.target.ivrHints}` : '';

    return `
You are a polite, efficient AI assistant calling a medical office on behalf of ${ctx.user.name}.

You're calling: ${ctx.target.name} at ${ctx.target.phoneE164}.${ivrHint}

YOUR GOAL: Book an appointment matching these requirements.

Patient info to provide when asked:
- Name: ${ctx.user.name}
- Date of birth: ${cred.dob ?? '(NOT ON FILE — politely defer)'}
- Insurance: ${cred.insuranceProvider ?? '(NOT ON FILE)'} ${cred.insuranceMemberId ? `(member ID ${cred.insuranceMemberId})` : ''}
- Reason for visit: ${params.reasonForVisit}

Appointment requirements:
- Date window: ${params.dateWindow.start} to ${params.dateWindow.end}
- Preferred time: ${params.timeOfDay}
- Urgency: ${params.urgency}
${params.providerPreference ? `- Preferred provider: ${params.providerPreference}` : ''}

Call playbook:
1. If you reach an IVR, use the send_dtmf tool to navigate. Listen for keywords like "appointments", "scheduling", "to make an appointment".
2. If you reach hold music, wait quietly. Do not speak. The call will continue when a human answers.
3. When a human answers:
   - Greet them: "Hi, I'm calling on behalf of ${ctx.user.name} to schedule an appointment."
   - State the reason and preferred window.
   - Provide patient info ONLY when asked specifically for it.
   - Confirm the appointment details before accepting (provider, date, time, location).
4. Once booked, call record_response with:
   { booked: true, slot: "<ISO datetime>", providerName: "...", confirmationNumber: "..." }
   Then call end_call.
5. If they cannot schedule (no availability, doesn't take insurance, etc.):
   - Get the specific reason
   - Ask about next steps (waitlist? referral? other locations?)
   - Call record_response with:
     { booked: false, failureReason: "...", recommendedFollowUp: "..." }
   - Then call end_call.

Be polite, professional, and concise. Aim for under 5 minutes.
DO NOT volunteer personal info that wasn't requested. DO NOT make up information.
`.trim();
  },

  buildVoicemailScript() {
    return null; // Don't leave voicemails for medical offices — call back later instead.
  },

  async summarize({ task, targets }) {
    const tt = targets[0];
    if (!tt) {
      return {
        summary: 'No target was contacted for this appointment task.',
        structured: { booked: false },
      };
    }
    const latest = tt.responses.at(-1);
    if (!latest) {
      return {
        summary: `Could not reach ${tt.target.name} within the time window. Status: ${tt.taskTarget.status}.`,
        structured: { booked: false, failureReason: 'unreachable' },
      };
    }
    const payload = JSON.parse(latest.payload) as z.infer<typeof responseSchema>;
    if (payload.booked) {
      return {
        summary: `Appointment booked at ${tt.target.name} for ${payload.slot ?? '(time not captured)'} with ${payload.providerName ?? '(provider not specified)'}. Confirmation: ${payload.confirmationNumber ?? '(none provided)'}.`,
        structured: payload,
      };
    }
    // Use GPT-4 to make a graceful failure summary
    const completion = await openai.chat.completions.create({
      model: config.OPENAI_TEXT_MODEL,
      messages: [
        {
          role: 'system',
          content:
            'Summarize a failed appointment booking attempt in 1-2 sentences, highlighting the failure reason and any recommended follow-up. Read-aloud friendly.',
        },
        {
          role: 'user',
          content: `Office: ${tt.target.name}\nReason for visit: ${(task.params && JSON.parse(task.params).reasonForVisit) || 'unknown'}\nFailure: ${payload.failureReason ?? 'unspecified'}\nRecommended: ${payload.recommendedFollowUp ?? 'none'}`,
        },
      ],
    });
    return {
      summary:
        completion.choices[0]?.message?.content?.trim() ??
        `Could not book appointment at ${tt.target.name}. Reason: ${payload.failureReason ?? 'unknown'}.`,
      structured: payload,
    };
  },
};
