import { z } from 'zod';
import type { Playbook } from './types.js';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must use YYYY-MM-DD');
const money = z.number().finite().nonnegative();

export const automotiveTaskParamsSchema = z
  .object({
    mode: z.enum(['quote_collection', 'book_appointment']),
    vehicle: z.object({
      year: z.number().int().min(1886).max(2100),
      make: z.string().trim().min(1),
      model: z.string().trim().min(1),
      trim: z.string().trim().optional(),
      mileage: z.number().int().nonnegative().optional(),
      vin: z.string().trim().toUpperCase().regex(/^[A-HJ-NPR-Z0-9]{17}$/).optional(),
    }),
    serviceRequest: z.string().trim().min(1),
    symptoms: z.string().trim().optional(),
    drivability: z.enum(['drivable', 'limited', 'unsafe', 'unknown']).default('unknown'),
    dateWindow: z.object({ start: isoDate, end: isoDate }),
    timeOfDay: z.enum(['morning', 'afternoon', 'either']).default('either'),
    transportationNeed: z
      .enum(['none', 'wait', 'drop_off', 'shuttle', 'loaner'])
      .default('none'),
    maxDiagnosticFeeUsd: money,
  })
  .superRefine((value, ctx) => {
    if (value.dateWindow.start > value.dateWindow.end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dateWindow', 'end'],
        message: 'End date must be on or after start date',
      });
    }
  });

const estimateSchema = z.object({
  type: z.enum(['firm', 'range', 'preliminary', 'inspection_required']),
  lowUsd: money.optional(),
  highUsd: money.optional(),
  diagnosticFeeUsd: money.optional(),
  partsUsd: money.optional(),
  laborUsd: money.optional(),
  taxesAndFeesUsd: money.optional(),
  taxesIncluded: z.boolean().optional(),
  warranty: z.string().trim().optional(),
  validUntil: z.string().trim().optional(),
}).superRefine((value, ctx) => {
  if (value.lowUsd !== undefined && value.highUsd !== undefined && value.lowUsd > value.highUsd) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['highUsd'],
      message: 'High estimate must be greater than or equal to low estimate',
    });
  }
});

const appointmentSchema = z.object({
  scheduledAt: z.string().trim().min(1),
  confirmationNumber: z.string().trim().optional(),
  dropOffInstructions: z.string().trim().optional(),
  transportation: z.string().trim().optional(),
});

export const automotiveResponseSchema = z
  .object({
    outcome: z.enum([
      'quote_provided',
      'appointment_booked',
      'needs_approval',
      'unavailable',
      'could_not_quote',
    ]),
    estimate: estimateSchema.optional(),
    appointment: appointmentSchema.optional(),
    earliestAvailability: z.string().trim().optional(),
    approvalRequired: z.boolean().default(false),
    approvalReason: z.string().trim().optional(),
    notes: z.string().trim().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.outcome === 'quote_provided' && !value.estimate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['estimate'],
        message: 'A provided quote requires estimate details',
      });
    }
    if (value.outcome === 'appointment_booked' && !value.appointment) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['appointment'],
        message: 'A booked appointment requires appointment details',
      });
    }
    if (value.outcome === 'appointment_booked' && value.estimate?.diagnosticFeeUsd === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['estimate', 'diagnosticFeeUsd'],
        message: 'A booked appointment requires the confirmed diagnostic fee, including zero',
      });
    }
    if (value.outcome === 'needs_approval' && (!value.approvalRequired || !value.approvalReason)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['approvalRequired'],
        message: 'An approval-required outcome must include the approval flag and reason',
      });
    }
    if (value.outcome !== 'needs_approval' && value.approvalRequired) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['approvalRequired'],
        message: 'Approval-required responses must use the needs_approval outcome',
      });
    }
  });

const targetParamsSchema = z.object({}).passthrough();

type AutomotiveParams = z.infer<typeof automotiveTaskParamsSchema>;
type AutomotiveResponse = z.infer<typeof automotiveResponseSchema>;

export const automotiveService: Playbook<
  typeof automotiveTaskParamsSchema,
  typeof targetParamsSchema,
  typeof automotiveResponseSchema
> = {
  kind: 'automotive_service',
  targetKind: 'business',
  taskParamsSchema: automotiveTaskParamsSchema,
  targetParamsSchema,
  responseSchema: automotiveResponseSchema,
  defaultTimeoutMs: 4 * 60 * 60 * 1000,
  outreachTools: ['record_response', 'send_dtmf', 'end_call'],
  needsCredentials: false,

  validateTargetCount(params, count) {
    if (params.mode === 'book_appointment' && count !== 1) {
      throw new Error('Service appointment tasks require exactly one shop');
    }
    if (params.mode === 'quote_collection' && count < 2) {
      throw new Error('Quote collection tasks require at least two shops');
    }
  },

  validateResponse(response, params) {
    if (params.mode === 'quote_collection' && response.outcome === 'appointment_booked') {
      throw new Error('Quote collection tasks cannot book an appointment');
    }
    if (response.outcome === 'appointment_booked') {
      const fee = response.estimate?.diagnosticFeeUsd;
      if (fee === undefined || fee > params.maxDiagnosticFeeUsd) {
        throw new Error('Booked appointment exceeds the delegated diagnostic-fee authority');
      }
    }
  },

  buildOutreachPrompt(ctx) {
    const params = ctx.taskParams as AutomotiveParams;
    const vehicle = formatVehicle(params);
    const modeInstructions =
      params.mode === 'quote_collection'
        ? `Collect a phone estimate for the requested work. Ask whether it is firm, a range, preliminary, or requires an inspection. Ask for parts, labor, diagnostic fee, taxes/fees, warranty, estimate validity, and earliest availability when those details are available. Do not book or authorize work.`
        : `Book a service appointment within ${params.dateWindow.start} to ${params.dateWindow.end}, preferably ${params.timeOfDay}. You may agree to a diagnostic fee only when it is no more than $${params.maxDiagnosticFeeUsd.toFixed(2)}. Confirm the exact date, time, diagnostic fee, transportation arrangements, and confirmation number.`;

    return `
You are a concise AI assistant calling ${ctx.target.name} on behalf of ${ctx.user.name}.
Identify yourself clearly as an AI assistant at the start of the human conversation.

Goal: ${modeInstructions}

Vehicle:
- ${vehicle}
${params.vehicle.vin ? `- VIN: ${params.vehicle.vin}` : '- VIN: not provided; do not invent it'}
- Drivability: ${params.drivability}

Service request: ${params.serviceRequest}
${params.symptoms ? `Symptoms and context: ${params.symptoms}` : ''}
Preferred window: ${params.dateWindow.start} to ${params.dateWindow.end}, ${params.timeOfDay}
Transportation preference: ${params.transportationNeed}
Maximum diagnostic fee authorized for BOOKING only: $${params.maxDiagnosticFeeUsd.toFixed(2)}
${ctx.target.ivrHints ? `IVR notes: ${ctx.target.ivrHints}` : ''}

NON-NEGOTIABLE AUTHORITY LIMITS:
- Never authorize repairs, replacement parts, teardown/disassembly, towing, storage, rental charges, or payment.
- Never provide payment information.
- Never accept a diagnostic fee above the stated cap.
- If the shop requires any forbidden authorization or a diagnostic fee above the cap, do not agree. Capture the proposed terms with outcome "needs_approval" and a specific approvalReason.
- A quote is informational only. Do not describe it as approved.

Call handling:
1. Use send_dtmf for an IVR and wait quietly during hold music.
2. Speak to a service advisor, state the vehicle and service request, and follow the goal above.
3. Before ending, repeat back all amounts, what they include, availability, and any appointment details.
4. Call record_response exactly once. Only include numeric fields the shop actually stated. Never use zero as a placeholder; diagnosticFeeUsd may be zero only if the shop explicitly confirms there is no diagnostic fee. Use one of these patterns:
   - Quote: {"outcome":"quote_provided","estimate":{"type":"range","lowUsd":450,"highUsd":650,"diagnosticFeeUsd":95,"partsUsd":300,"laborUsd":150,"taxesAndFeesUsd":45,"taxesIncluded":false,"warranty":"12 months","validUntil":"2026-08-31"},"earliestAvailability":"2026-08-12","approvalRequired":false,"notes":"Example shape; replace with stated facts and omit unknown fields."}
   - Booked: {"outcome":"appointment_booked","estimate":{"type":"inspection_required","diagnosticFeeUsd":95},"appointment":{"scheduledAt":"2026-08-12 9:00 AM","confirmationNumber":"ABC123","dropOffInstructions":"Use service entrance","transportation":"Shuttle available"},"approvalRequired":false,"notes":"Replace with confirmed details."}
   - Escalation: {"outcome":"needs_approval","estimate":{"type":"inspection_required","diagnosticFeeUsd":195},"approvalRequired":true,"approvalReason":"The required diagnostic fee exceeds the authorized cap.","earliestAvailability":"2026-08-12","notes":"Nothing was authorized."}
   - No result: {"outcome":"unavailable|could_not_quote","approvalRequired":false,"notes":"..."}
5. Then call end_call.

Do not invent prices, availability, VIN, confirmation details, or shop policies.
`.trim();
  },

  buildVoicemailScript() {
    return null;
  },

  async summarize({ taskParams, targets }) {
    const params = automotiveTaskParamsSchema.parse(taskParams);
    const shops = targets.map(({ target, taskTarget, responses }) => {
      const latest = responses.at(-1);
      if (!latest) {
        return {
          targetId: target.id,
          shopName: target.name,
          status: taskTarget.status,
          response: null,
        };
      }
      return {
        targetId: target.id,
        shopName: target.name,
        status: taskTarget.status,
        response: automotiveResponseSchema.parse(JSON.parse(latest.payload)),
      };
    });

    const responses = shops
      .map((shop) => ({ shop, response: shop.response }))
      .filter((entry): entry is { shop: (typeof shops)[number]; response: AutomotiveResponse } =>
        entry.response !== null,
      );
    const approvals = responses.filter(({ response }) => response.approvalRequired);

    let summary: string;
    if (params.mode === 'book_appointment') {
      const booked = responses.find(({ response }) => response.outcome === 'appointment_booked');
      if (booked?.response.appointment) {
        const fee = booked.response.estimate?.diagnosticFeeUsd;
        summary = `Service appointment booked with ${booked.shop.shopName} for ${booked.response.appointment.scheduledAt}${fee === undefined ? '' : ` with a $${fee.toFixed(2)} diagnostic fee`}. No repair work, parts, payment, or towing was authorized.`;
      } else if (approvals[0]) {
        summary = `${approvals[0].shop.shopName} requires approval before booking: ${approvals[0].response.approvalReason ?? 'terms exceed the delegated authority'}. Nothing was authorized.`;
      } else {
        summary = `No service appointment was booked. ${responses.length > 0 ? 'Review the shop response for availability and next steps.' : 'The shop did not provide a usable response.'}`;
      }
    } else {
      const quotes = responses.filter(({ response }) => response.outcome === 'quote_provided');
      const priced = quotes
        .map((entry) => ({ ...entry, comparable: comparableEstimate(entry.response) }))
        .filter((entry): entry is typeof entry & { comparable: number } => entry.comparable !== null)
        .sort((a, b) => a.comparable - b.comparable);
      const lowest = priced[0];
      summary = `${quotes.length} of ${targets.length} shops provided an estimate.${lowest ? ` The lowest disclosed starting estimate is ${formatUsd(lowest.comparable)} from ${lowest.shop.shopName}.` : ''}${approvals.length ? ` ${approvals.length} shop${approvals.length === 1 ? '' : 's'} require${approvals.length === 1 ? 's' : ''} your approval for additional terms.` : ''} No repair work was authorized.`;
    }

    return {
      summary,
      structured: {
        mode: params.mode,
        vehicle: params.vehicle,
        authority: {
          maxDiagnosticFeeUsd: params.maxDiagnosticFeeUsd,
          repairsAuthorized: false,
          paymentAuthorized: false,
          towingAuthorized: false,
        },
        shops,
      },
    };
  },
};

function formatVehicle(params: AutomotiveParams): string {
  const { year, make, model, trim, mileage } = params.vehicle;
  return `${year} ${make} ${model}${trim ? ` ${trim}` : ''}${mileage === undefined ? '' : `, ${mileage.toLocaleString('en-US')} miles`}`;
}

function comparableEstimate(response: AutomotiveResponse): number | null {
  const estimate = response.estimate;
  if (!estimate) return null;
  return estimate.lowUsd ?? estimate.highUsd ?? null;
}

function formatUsd(value: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}
