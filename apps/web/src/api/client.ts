/**
 * Typed REST client. Reads VITE_API_BASE_URL at build time;
 * defaults to '' (same-origin via Vite proxy in dev).
 */

const BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let body: unknown;
    const text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
    throw new ApiError(res.status, body);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export class ApiError extends Error {
  constructor(public status: number, public body: unknown) {
    super(formatApiError(status, body));
  }
}

function formatApiError(status: number, body: unknown): string {
  if (typeof body === 'string' && body.trim()) return `API ${status}: ${body.trim()}`;
  if (body && typeof body === 'object' && 'error' in body) {
    return `API ${status}: ${String((body as { error: unknown }).error)}`;
  }
  return `API ${status}`;
}

// ─── Types (kept loose; mirror server-side Prisma types) ─────────────────────

export interface User {
  id: string;
  name: string;
  phoneE164: string;
  email: string | null;
}

export interface Credentials {
  dob?: string;
  insuranceProvider?: string;
  insuranceMemberId?: string;
  defaultReasonForVisit?: string;
  extra?: Record<string, string>;
}

export interface Target {
  id: string;
  kind: 'person' | 'business';
  name: string;
  phoneE164: string;
  email: string | null;
  ivrHints: string | null;
  hours: string | null;
  notes: string | null;
}

export interface Task {
  id: string;
  kind: string;
  title: string;
  context: string;
  params: string;
  status: string;
  resultSummary: string | null;
  resultStructured: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  timeoutAt: string;
  targets?: TaskTargetWithTarget[];
}

export interface TaskTargetWithTarget {
  id: string;
  taskId: string;
  targetId: string;
  status: string;
  attemptCount: number;
  playbookParams: string;
  target: Target;
  attempts?: CallAttempt[];
  messages?: Message[];
  responses?: TaskResponse[];
  conversations?: Conversation[];
}

export interface CallAttempt {
  id: string;
  direction: 'outbound' | 'inbound';
  twilioCallSid: string | null;
  outcome: string;
  startedAt: string;
  endedAt: string | null;
  conversationId: string | null;
}

export interface Message {
  id: string;
  direction: 'outbound' | 'inbound';
  body: string;
  status: string;
  createdAt: string;
}

export interface TaskResponse {
  id: string;
  payload: string;
  source: 'voice' | 'sms';
  capturedAt: string;
}

export interface Conversation {
  id: string;
  channel: string;
  startedAt: string;
  endedAt: string | null;
  turns: Turn[];
}

export interface Turn {
  id: string;
  role: 'user' | 'agent' | 'system';
  text: string | null;
  toolCall: string | null;
  at: string;
}

export interface ExperimentRun {
  id: string;
  name: string;
  mode: string;
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  manifest: string;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  _count?: { turns: number; votes: number };
  turns?: ExperimentTurnMetric[];
  votes?: ExperimentVote[];
}

export interface DecisionTemplate {
  id: string;
  level: 'basic' | 'advanced';
  status: 'executable' | 'planned';
  title: string;
  question: string;
  description: string;
  defaultArms: string[];
  defaultScenarios: string[];
  recommendedSampleSize: number;
  trustedMetrics: string[];
  ignoredMetrics: string[];
  requiredCapabilities: string[];
  tradeoffs: string[];
  reportGuidance: string;
  nextExperiment?: string;
}

export interface ExperimentTurnMetric {
  id: string;
  runId: string;
  scenario: string;
  arm: string;
  turnIndex: number;
  sampleIndex: number;
  path: string;
  events: string;
  metrics: string;
  audioPath: string | null;
}

export interface ExperimentVote {
  id: string;
  runId: string;
  scenario: string;
  turnIndex: number;
  armA: string;
  armB: string;
  winner: 'A' | 'B' | 'tie';
  createdAt: string;
}

export interface LiveSetup {
  checks: Record<string, { state: 'ready' | 'missing' | 'error' | 'unknown'; detail: string }>;
  agentName: string;
  workerRegion: string;
  limits: {
    sessionSeconds: number;
    dailyCalls: number;
    dailyCallsPerPerson: number;
    monthlyBudgetUsd: number;
  };
  arms: Array<{
    id: string;
    provider: string;
    label: string;
    note: string;
    keyUrl: string | null;
    state: 'ready' | 'missing-keys' | 'not-built';
    missing: string[];
    maxCallUsd: number; sessionSeconds: number;
  }>;
}

export interface LiveSessionStart {
  sessionId: string;
  serverUrl: string;
  participantToken: string;
  arm: string;
  provider: string;
  sessionSeconds: number;
  maxCallUsd: number;
  workerRegion: string;
}

export interface LiveResults {
  winner: string | null;
  warning: string | null;
  arms: Array<{
    arm: string; provider: string; calls: number; people: number; ratings: number;
    whole: number | null; voice: number | null; face: number | null;
    idle: number | null; lipSync: number | null;
    medianFirstAudioMs: number | null; medianFirstVideoMs: number | null;
    medianDurationMs: number | null; reservedUsd: number; regions: string[]; medianResponseMs: number|null; medianLlmTtftMs: number|null; medianTtsTtfbMs: number|null; medianEndOfUtteranceMs: number|null; splitTurns: number; interruptions: number; estimatedUsd: number|null;
  }>;
  sessions: Array<{
    id: string; arm: string; participant: string; status: string;
    endReason: string | null; rating: string | null; createdAt: string;
  }>;
}

// ─── Endpoints ───────────────────────────────────────────────────────────────

export const api = {
  me: () => req<{ user: User | null; credentials: Credentials | null }>('/api/me'),
  updateCredentials: (creds: Credentials) =>
    req<{ ok: true }>('/api/me/credentials', {
      method: 'PUT',
      body: JSON.stringify(creds),
    }),

  listTargets: (kind?: 'person' | 'business') =>
    req<Target[]>(`/api/targets${kind ? `?kind=${kind}` : ''}`),
  createTarget: (data: Omit<Target, 'id'>) =>
    req<Target>('/api/targets', { method: 'POST', body: JSON.stringify(data) }),
  updateTarget: (id: string, data: Partial<Omit<Target, 'id'>>) =>
    req<Target>(`/api/targets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteTarget: (id: string) =>
    req<void>(`/api/targets/${id}`, { method: 'DELETE' }),

  listTasks: (filters?: { status?: string; kind?: string }) => {
    const search = new URLSearchParams();
    if (filters?.status) search.set('status', filters.status);
    if (filters?.kind) search.set('kind', filters.kind);
    const query = search.size > 0 ? `?${search.toString()}` : '';
    return req<Task[]>(`/api/tasks${query}`);
  },
  getTask: (id: string) => req<Task>(`/api/tasks/${id}`),
  createTask: (data: {
    kind: string;
    title: string;
    context: string;
    params: Record<string, unknown>;
    targets: Array<{ targetId: string; playbookParams: Record<string, unknown> }>;
  }) => req<Task>('/api/tasks', { method: 'POST', body: JSON.stringify(data) }),
  cancelTask: (id: string) => req<void>(`/api/tasks/${id}`, { method: 'DELETE' }),
  retryTaskTarget: (taskId: string, taskTargetId: string) =>
    req<{ accepted: true }>(`/api/tasks/${taskId}/targets/${taskTargetId}/retry`, {
      method: 'POST',
    }),

  createConversation: () =>
    req<{ id: string }>('/api/conversations', { method: 'POST' }),
  addConversationTurn: (
    id: string,
    data: { role: 'user' | 'agent' | 'system'; text?: string; toolCall?: Record<string, unknown> },
  ) =>
    req<{ id: string }>(`/api/conversations/${id}/turns`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  endConversation: (id: string) =>
    req<void>(`/api/conversations/${id}/end`, { method: 'POST' }),

  createOrchestratorSession: () =>
    req<{ session: { client_secret: { value: string }; id: string; model: string } }>(
      '/api/sessions/orchestrator',
      { method: 'POST' },
    ),

  listExperimentRuns: () => req<ExperimentRun[]>('/api/experiments/runs'),
  listDecisionTemplates: () => req<DecisionTemplate[]>('/api/experiments/decisions'),
  startExperimentRun: (data: {
    name?: string;
    sampleSize: number;
    scenarios?: string[];
    arms?: string[];
    decisionTemplateId?: string;
  }) =>
    req<ExperimentRun>('/api/experiments/runs', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getExperimentRun: (id: string) => req<ExperimentRun>(`/api/experiments/runs/${id}`),
  experimentClipUrl: (runId: string, turnId: string) =>
    `${BASE}/api/experiments/runs/${encodeURIComponent(runId)}/turns/${encodeURIComponent(turnId)}/audio`,
  getLiveSetup: () => req<LiveSetup>('/api/experiments/live/setup'),
  startLiveSession: (data: { armId: string; participant: string; testCall?: boolean }) =>
    req<LiveSessionStart>('/api/experiments/live/sessions', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  endLiveSession: (
    id: string,
    data: {
      endReason: 'person-left' | 'limit' | 'error';
      transcript?: Array<{ role: 'user' | 'assistant'; text: string }>;
      metrics?: Record<string, number>;
    },
  ) =>
    req<{ ok: true }>(`/api/experiments/live/sessions/${encodeURIComponent(id)}/end`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  rateLiveSession: (
    id: string,
    data: { whole: number; voice: number; face: number | null; idle: number | null; lipSync: number | null; notes: string },
  ) =>
    req<{ ok: true }>(`/api/experiments/live/sessions/${encodeURIComponent(id)}/rating`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  liveText: (data:{participant:string;messages:Array<{role:string;content:string}>}) => req<{text:string}>('/api/experiments/live/text',{method:'POST',body:JSON.stringify(data)}),
  getLiveResults: () => req<LiveResults>('/api/experiments/live/results'),
  liveExportUrl: `${BASE}/api/experiments/live/export`,
  voteOnExperimentClip: (
    id: string,
    data: { scenario: string; turnIndex: number; armA: string; armB: string; winner: 'A' | 'B' | 'tie' },
  ) =>
    req<{ id: string }>(`/api/experiments/runs/${id}/votes`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};
