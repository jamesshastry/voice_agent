import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlaybookContext } from './types.js';
import {
  automotiveResponseSchema,
  automotiveService,
  automotiveTaskParamsSchema,
} from './automotive_service.js';

const taskParams = {
  mode: 'book_appointment' as const,
  vehicle: { year: 2021, make: 'Toyota', model: 'RAV4', mileage: 42_000 },
  serviceRequest: 'Diagnose front brake vibration',
  symptoms: 'Steering wheel shakes while braking above 45 mph',
  drivability: 'limited' as const,
  dateWindow: { start: '2026-08-03', end: '2026-08-07' },
  timeOfDay: 'morning' as const,
  transportationNeed: 'shuttle' as const,
  maxDiagnosticFeeUsd: 150,
};

test('automotive schemas accept a bounded booking and structured quote', () => {
  assert.equal(automotiveTaskParamsSchema.parse(taskParams).vehicle.mileage, 42_000);
  const quote = automotiveResponseSchema.parse({
    outcome: 'quote_provided',
    estimate: {
      type: 'range',
      lowUsd: 450,
      highUsd: 650,
      diagnosticFeeUsd: 99,
      warranty: '12 months',
    },
    approvalRequired: false,
  });
  assert.equal(quote.estimate?.highUsd, 650);
});

test('automotive response schema requires booking and escalation details', () => {
  assert.throws(() =>
    automotiveResponseSchema.parse({ outcome: 'appointment_booked', approvalRequired: false }),
  );
  assert.throws(() =>
    automotiveResponseSchema.parse({ outcome: 'needs_approval', approvalRequired: true }),
  );
  assert.throws(() =>
    automotiveResponseSchema.parse({
      outcome: 'unavailable',
      approvalRequired: true,
      approvalReason: 'Inconsistent state',
    }),
  );
});

test('automotive booking validation enforces mode and diagnostic-fee authority', () => {
  const withinCap = automotiveResponseSchema.parse({
    outcome: 'appointment_booked',
    estimate: { type: 'inspection_required', diagnosticFeeUsd: 95 },
    appointment: { scheduledAt: '2026-08-05 9:00 AM' },
    approvalRequired: false,
  });
  const aboveCap = automotiveResponseSchema.parse({
    outcome: 'appointment_booked',
    estimate: { type: 'inspection_required', diagnosticFeeUsd: 195 },
    appointment: { scheduledAt: '2026-08-05 9:00 AM' },
    approvalRequired: false,
  });

  assert.doesNotThrow(() => automotiveService.validateResponse?.(withinCap, taskParams));
  assert.throws(() => automotiveService.validateResponse?.(aboveCap, taskParams));
  assert.throws(() =>
    automotiveService.validateResponse?.(withinCap, {
      ...taskParams,
      mode: 'quote_collection',
    }),
  );
});

test('automotive target counts match the selected mode', () => {
  assert.throws(() => automotiveService.validateTargetCount?.(taskParams, 2));
  assert.doesNotThrow(() => automotiveService.validateTargetCount?.(taskParams, 1));
  assert.throws(() =>
    automotiveService.validateTargetCount?.({ ...taskParams, mode: 'quote_collection' }, 1),
  );
  assert.doesNotThrow(() =>
    automotiveService.validateTargetCount?.({ ...taskParams, mode: 'quote_collection' }, 2),
  );
});

test('automotive outreach prompt states the authority boundary', () => {
  const prompt = automotiveService.buildOutreachPrompt({
    user: { name: 'James' },
    target: { name: 'Example Auto', phoneE164: '+14155550100', ivrHints: null },
    taskParams,
    targetPlaybookParams: {},
    credentials: null,
  } as unknown as PlaybookContext);

  assert.match(prompt, /AI assistant/);
  assert.match(prompt, /Never authorize repairs/);
  assert.match(prompt, /\$150\.00/);
  assert.match(prompt, /Never provide payment information/);
  assert.match(prompt, /Never use zero as a placeholder/);
  assert.doesNotMatch(prompt, /"lowUsd":0/);
});

test('automotive quote summary compares disclosed totals without authorizing work', async () => {
  const quoteParams = { ...taskParams, mode: 'quote_collection' as const };
  const result = await automotiveService.summarize({
    user: {} as never,
    task: {} as never,
    taskParams: quoteParams,
    targets: [
      {
        target: { id: 'shop-1', name: 'Precision Auto' } as never,
        taskTarget: { status: 'RESPONDED' } as never,
        responses: [
          {
            payload: JSON.stringify({
              outcome: 'quote_provided',
              estimate: { type: 'range', lowUsd: 480, highUsd: 620 },
              approvalRequired: false,
            }),
          } as never,
        ],
      },
      {
        target: { id: 'shop-2', name: 'Neighborhood Garage' } as never,
        taskTarget: { status: 'RESPONDED' } as never,
        responses: [
          {
            payload: JSON.stringify({
              outcome: 'needs_approval',
              estimate: { type: 'inspection_required', diagnosticFeeUsd: 195 },
              approvalRequired: true,
              approvalReason: 'Diagnostic fee exceeds the cap',
            }),
          } as never,
        ],
      },
    ],
  });

  assert.match(result.summary, /\$480\.00 from Precision Auto/);
  assert.match(result.summary, /No repair work was authorized/);
  assert.equal((result.structured.shops as unknown[]).length, 2);
});
