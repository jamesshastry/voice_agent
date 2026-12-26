import { expect, test, type Page } from '@playwright/test';

const setup = {
  checks: {
    database: { state: 'ready', detail: 'Postgres answered.' },
    livekit: { state: 'ready', detail: 'LiveKit accepted the keys.' },
    brain: { state: 'ready', detail: 'The shared brain is ready.' },
    worker: { state: 'unknown', detail: 'A worker must be running.' },
    voice: { state: 'ready', detail: 'ElevenLabs will speak.' },
  },
  agentName: 'voice-agent-sandbox',
  workerRegion: 'us-east',
  limits: { sessionSeconds: 180, dailyCalls: 20, dailyCallsPerPerson: 10, monthlyBudgetUsd: 20 },
  arms: [
    { id: 'live-none', provider: 'none', label: 'Voice only (control)', note: 'No face.', keyUrl: null, state: 'ready', missing: [], maxCallUsd: 0.24 },
    { id: 'live-anam', provider: 'anam', label: 'Anam', note: 'One face.', keyUrl: 'https://lab.anam.ai/api-keys', state: 'ready', missing: [], maxCallUsd: 1.05 },
  ],
};

async function mockApi(page: Page): Promise<void> {
  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    const json = (body: unknown) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/live/setup')) return json(setup);
    if (url.includes('/live/results')) return json({ winner: null, warning: 'No winner yet. Every face needs five rated calls from at least three people.', arms: [], sessions: [] });
    if (url.includes('/live/text')) return json({ text: 'This experiment compares how faces feel.' });
    if (url.includes('/experiments/decisions')) return json([{ id:'x', level:'basic', status:'planned', title:'Tools', question:'Can it act?', description:'A lesson.', defaultArms:[], defaultScenarios:[], recommendedSampleSize:5, trustedMetrics:['success'], ignoredMetrics:['delay'], requiredCapabilities:[], tradeoffs:['Speed can hide errors.'], reportGuidance:'Count failures.' }]);
    if (url.includes('/api/tasks')) return json([]);
    if (url.includes('/api/me')) return json({ user: null, credentials: null });
    return json([]);
  });
}

test.beforeEach(async ({ page }) => mockApi(page));

test('live page shows setup, caps, and no early winner', async ({ page }) => {
  await page.goto('/experiments/live');
  await expect(page.getByRole('heading', { name: 'Live avatars' })).toBeVisible();
  await expect(page.getByText(/No winner yet/)).toBeVisible();
  await expect(page.getByLabel(/Your name/)).toBeVisible();
});

test('text works without a microphone and stays out of results', async ({ page }) => {
  await page.goto('/experiments/live');
  await page.getByLabel(/Your name/).fill('James');
  await page.getByLabel(/Your message/).fill('What is this for?');
  await page.getByRole('button', { name: 'Send text' }).click();
  await expect(page.getByText(/compares how faces feel/)).toBeVisible();
  await expect(page.getByText(/typing isn't a voice test/)).toBeVisible();
});

test('deep links and lessons load', async ({ page }) => {
  await page.goto('/experiments/learn');
  await expect(page.getByText('Learn the decisions')).toBeVisible();
  await expect(page.getByText(/Don't use it for|Don’t use it for/)).toBeVisible();
});

test('a call cannot start without a name', async ({ page }) => {
  await page.goto('/experiments/live');
  await expect(page.getByRole('button', { name: 'Start call' })).toBeDisabled();
});
