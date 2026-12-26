import type { MetricEvent } from './metrics.js';

export type MeasurementPath = 'server-WS' | 'browser-WebRTC' | 'vendor-E2E';
export type VoiceRole = 'user' | 'agent';

export interface VoiceBrain {
  connect(): Promise<void>;
  pushAudio(pcm16: Buffer): void;
  commitAudio?(): void | Promise<void>;
  cancel(): void;
  close(): void;
}

export interface VoiceBrainCallbacks {
  onAudioOut(pcm16: Buffer): void;
  onTranscriptDelta(role: VoiceRole, text: string): void;
  onToolCalled?(name: string, args: unknown): void;
  onMetric(ev: MetricEvent): void;
  onEnded?(): void;
}

export interface ArmConfig {
  id: string;
  label: string;
  architecture: 's2s' | 'cascaded' | 'browser-webrtc' | 'vendor-e2e';
  path: MeasurementPath;
  stt?: string;
  llm?: string;
  tts?: string;
  voice?: string;
  vadSilenceMs?: number;
  enabled?: boolean;
}

export interface ScenarioManifest {
  name: string;
  direction: 'inbound' | 'outbound';
  simulatedUser: {
    role: string;
    presentingIssue?: string;
    goal?: string;
    emotionalArc?: string;
    terseness?: string;
    interruptPropensity?: 'low' | 'medium' | 'high';
    languageAccent?: string;
  };
  agentPersona: {
    playbook?: 'group_coordination' | 'doctor_appointment';
    systemPrompt?: string;
  };
  qualityRubric: string[];
  turnCount: number;
  endCondition: string;
  primaryAxis: string;
  turns?: ScenarioTurn[];
}

export interface ScenarioTurn {
  file: string;
  transcript?: string;
  withinTurnPauses?: Array<{ startMs: number; endMs: number }>;
  bargeIn?: { offsetMs: number };
  checks?: import('./evaluate.js').ScenarioChecks;
}

export interface ExperimentManifest {
  name: string;
  mode: 'replay' | 'simulated-user' | 'live';
  sampleSize: number;
  statsSeed?: number;
  decision?: {
    templateId: string;
    level: DecisionLevel;
    question: string;
    trustedMetrics: string[];
    ignoredMetrics: string[];
    reportGuidance: string;
  };
  arms: ArmConfig[];
  scenarios: string[];
  matrix: Array<{ arm: string; scenario: string }>;
}

export type DecisionLevel = 'basic' | 'advanced';
export type DecisionCapabilityStatus = 'executable' | 'planned';

export interface DecisionTemplate {
  id: string;
  level: DecisionLevel;
  status: DecisionCapabilityStatus;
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

export interface RunPaths {
  rootDir: string;
  jsonlPath: string;
  reportMarkdownPath: string;
  dashboardHtmlPath: string;
}
