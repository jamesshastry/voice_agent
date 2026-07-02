import type { AgentDef } from '../agents/types.js';
import { MetricsCollector } from './metrics.js';
import type { VoiceBrain, VoiceBrainCallbacks } from './types.js';
import type { LlmProvider, SttProvider, TtsProvider } from './providers/types.js';

export class CascadedVoiceBrain implements VoiceBrain {
  private readonly inputChunks: Buffer[] = [];
  private readonly metrics = new MetricsCollector();
  private cancelled = false;

  constructor(
    private readonly opts: {
      agent: AgentDef;
      stt: SttProvider;
      llm: LlmProvider;
      tts: TtsProvider;
      callbacks: VoiceBrainCallbacks;
    },
  ) {}

  async connect(): Promise<void> {
    for (const provider of [this.opts.stt, this.opts.llm, this.opts.tts]) {
      if (!provider.isAvailable()) throw new Error(`Provider unavailable: ${provider.id}`);
    }
  }

  pushAudio(pcm16: Buffer): void {
    this.inputChunks.push(pcm16);
  }

  async commitAudio(): Promise<void> {
    this.cancelled = false;
    const userAudio = Buffer.concat(this.inputChunks.splice(0));
    const userSpeechEnd = this.metrics.mark('user_speech_end');
    this.opts.callbacks.onMetric(userSpeechEnd);

    const stt = await this.opts.stt.transcribe(userAudio);
    this.opts.callbacks.onMetric(this.metrics.mark('stt_final', { provider: this.opts.stt.id }));
    this.opts.callbacks.onTranscriptDelta('user', stt.text);

    let sawFirstToken = false;
    const llm = await this.opts.llm.streamChat({
      systemPrompt: this.opts.agent.buildSystemPrompt(),
      messages: [{ role: 'user', content: stt.text }],
      onToken: (token) => {
        if (!sawFirstToken) {
          sawFirstToken = true;
          this.opts.callbacks.onMetric(this.metrics.mark('llm_first_token', { provider: this.opts.llm.id }));
        }
        this.opts.callbacks.onTranscriptDelta('agent', token);
      },
    });
    this.opts.callbacks.onMetric(this.metrics.mark('llm_last_token', { provider: this.opts.llm.id }));

    let sawFirstAudio = false;
    for await (const chunk of this.opts.tts.synthesize(llm.text)) {
      if (this.cancelled) break;
      if (!sawFirstAudio) {
        sawFirstAudio = true;
        this.opts.callbacks.onMetric(this.metrics.mark('tts_first_byte', { provider: this.opts.tts.id }));
        this.opts.callbacks.onMetric(this.metrics.mark('agent_first_audio'));
      }
      this.opts.callbacks.onAudioOut(chunk);
    }
  }

  cancel(): void {
    this.cancelled = true;
    this.opts.callbacks.onMetric(this.metrics.mark('agent_audio_stopped'));
  }

  close(): void {
    this.cancelled = true;
    this.opts.callbacks.onEnded?.();
  }
}
