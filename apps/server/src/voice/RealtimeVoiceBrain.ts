import type { AgentDef } from '../agents/types.js';
import { RealtimeSession } from '../realtime/RealtimeSession.js';
import type { ToolContext } from '../tools/types.js';
import type { VoiceBrain, VoiceBrainCallbacks } from './types.js';

export class RealtimeVoiceBrain implements VoiceBrain {
  private readonly session: RealtimeSession;

  constructor(opts: {
    agent: AgentDef;
    vadSilenceMs?: number;
    toolContext: ToolContext;
    callbacks: VoiceBrainCallbacks;
  }) {
    this.session = new RealtimeSession({
      agent: opts.agent,
      toolContext: opts.toolContext,
      onAudioOut: opts.callbacks.onAudioOut,
      onTranscriptDelta: opts.callbacks.onTranscriptDelta,
      onToolCalled: opts.callbacks.onToolCalled,
      onMetric: opts.callbacks.onMetric,
      onEnded: opts.callbacks.onEnded,
      vadSilenceMs: opts.vadSilenceMs,
    });
  }

  connect(): Promise<void> {
    return this.session.connect();
  }

  pushAudio(pcm16: Buffer): void {
    this.session.pushAudio(pcm16);
  }

  commitAudio(): void {
    this.session.commitAudio();
  }

  cancel(): void {
    this.session.cancel();
  }

  close(): void {
    this.session.close();
  }
}
