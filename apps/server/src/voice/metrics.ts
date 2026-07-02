export type MetricName =
  | 'user_speech_end'
  | 'stt_final'
  | 'llm_first_token'
  | 'llm_last_token'
  | 'tts_first_byte'
  | 'agent_first_audio'
  | 'user_barge_in_start'
  | 'agent_audio_stopped'
  | 'tool_called'
  | 'error';

export interface MetricEvent {
  name: MetricName;
  at: number;
  data?: Record<string, unknown>;
}

export interface DerivedTurnMetrics {
  e2eLatencyMs?: number;
  sttLatencyMs?: number;
  llmTtftMs?: number;
  llmDurationMs?: number;
  ttsTtfbMs?: number;
  bargeInLatencyMs?: number;
  toolCallCount: number;
  errorCount: number;
}

export class MetricsCollector {
  private readonly events: MetricEvent[] = [];

  mark(name: MetricName, data?: Record<string, unknown>, at = Date.now()): MetricEvent {
    const ev: MetricEvent = data ? { name, at, data } : { name, at };
    this.events.push(ev);
    return ev;
  }

  all(): MetricEvent[] {
    return [...this.events].sort((a, b) => a.at - b.at);
  }

  derived(): DerivedTurnMetrics {
    return deriveTurnMetrics(this.events);
  }
}

export function deriveTurnMetrics(events: readonly MetricEvent[]): DerivedTurnMetrics {
  const first = (name: MetricName): MetricEvent | undefined =>
    events.filter((ev) => ev.name === name).sort((a, b) => a.at - b.at)[0];

  const userSpeechEnd = first('user_speech_end');
  const sttFinal = first('stt_final');
  const llmFirstToken = first('llm_first_token');
  const llmLastToken = first('llm_last_token');
  const ttsFirstByte = first('tts_first_byte');
  const agentFirstAudio = first('agent_first_audio');
  const userBargeInStart = first('user_barge_in_start');
  const agentAudioStopped = first('agent_audio_stopped');

  return {
    e2eLatencyMs:
      userSpeechEnd && agentFirstAudio ? agentFirstAudio.at - userSpeechEnd.at : undefined,
    sttLatencyMs: userSpeechEnd && sttFinal ? sttFinal.at - userSpeechEnd.at : undefined,
    llmTtftMs: sttFinal && llmFirstToken ? llmFirstToken.at - sttFinal.at : undefined,
    llmDurationMs:
      llmFirstToken && llmLastToken ? llmLastToken.at - llmFirstToken.at : undefined,
    ttsTtfbMs: llmFirstToken && ttsFirstByte ? ttsFirstByte.at - llmFirstToken.at : undefined,
    bargeInLatencyMs:
      userBargeInStart && agentAudioStopped
        ? agentAudioStopped.at - userBargeInStart.at
        : undefined,
    toolCallCount: events.filter((ev) => ev.name === 'tool_called').length,
    errorCount: events.filter((ev) => ev.name === 'error').length,
  };
}
