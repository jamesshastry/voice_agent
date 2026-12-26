import type { AgentDef } from '../agents/types.js';
import { MetricsCollector } from './metrics.js';
import { SentenceQueue } from './sentences.js';
import type { VoiceBrain, VoiceBrainCallbacks } from './types.js';
import type { ChatMessage, LlmProvider, SttProvider, TtsProvider } from './providers/types.js';

export class CascadedVoiceBrain implements VoiceBrain {
  private readonly inputChunks: Buffer[] = [];
  private readonly metrics = new MetricsCollector();
  private cancelled = false;
  private controller = new AbortController();
  private readonly history: ChatMessage[] = [];

  constructor(
    private readonly opts: {
      agent: AgentDef;
      stt: SttProvider;
      llm: LlmProvider;
      tts: TtsProvider;
      callbacks: VoiceBrainCallbacks;
      toolsOverride?: any[];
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

    // The voice starts on the first sentence while the model keeps writing.
    // Waiting for the whole answer would measure a path nobody ships.
    this.controller = new AbortController();
    const queue = new SentenceQueue();
    const speaking: string[] = [];
    let sawFirstToken = false;
    let sawFirstAudio = false;
    let speakChain = Promise.resolve();
    const speak = (sentence: string) => {
      speaking.push(sentence);
      speakChain = speakChain.then(async () => {
        if (this.cancelled) return;
        for await (const chunk of this.opts.tts.synthesize(sentence, this.controller.signal)) {
          if (this.cancelled) return;
          if (!sawFirstAudio) {
            sawFirstAudio = true;
            this.opts.callbacks.onMetric(this.metrics.mark('tts_first_byte', { provider: this.opts.tts.id }));
            this.opts.callbacks.onMetric(this.metrics.mark('agent_first_audio'));
          }
          this.opts.callbacks.onAudioOut(chunk);
        }
      });
    };
    this.history.push({ role:'user', content:stt.text });
    const registry=this.opts.toolsOverride ? null : await import('../tools/index.js');
    const defs=this.opts.toolsOverride ?? registry!.getToolsByName(this.opts.agent.tools);
    const tools=defs.map((t:any)=>({name:t.name,description:t.description,parameters:t.parameters??{type:'object',additionalProperties:true}}));
    let llm:any;
    for (let round=0; round<4; round++) {
      llm = await this.opts.llm.streamChat({
        systemPrompt: this.opts.agent.buildSystemPrompt(), messages:[...this.history], tools,
        signal:this.controller.signal,
        onToken:(token)=>{
          if(!sawFirstToken){sawFirstToken=true;this.opts.callbacks.onMetric(this.metrics.mark('llm_first_token',{provider:this.opts.llm.id}));}
          this.opts.callbacks.onTranscriptDelta('agent',token);
          for(const sentence of queue.push(token)) speak(sentence);
        },
      });
      this.history.push({role:'assistant',content:llm.text,toolCalls:llm.toolCalls});
      if (!llm.toolCalls?.length) break;
      for (const call of llm.toolCalls) {
        this.opts.callbacks.onToolCalled?.(call.name,call.args);
        this.opts.callbacks.onMetric(this.metrics.mark('tool_called',{name:call.name}));
        let result:unknown;
        try { const tool=defs.find((t:any)=>t.name===call.name) ?? registry!.getTool(call.name); result=await tool.execute(tool.schema.parse(call.args),{userId:'experiment'}); }
        catch(err){ result={error:String(err)}; }
        this.history.push({role:'tool',toolCallId:call.id,content:JSON.stringify(result)});
      }
    }
    this.opts.callbacks.onMetric(this.metrics.mark('llm_last_token', { provider: this.opts.llm.id, inputTokens: llm.inputTokens ?? 0, outputTokens: llm.outputTokens ?? 0 }));
    for (const sentence of queue.flush()) speak(sentence);
    await speakChain;
    void speaking;
  }

  cancel(): void {
    this.cancelled = true;
    this.controller.abort();
    this.opts.callbacks.onMetric(this.metrics.mark('agent_audio_stopped'));
  }

  close(): void {
    this.cancelled = true;
    this.controller.abort();
    this.opts.callbacks.onEnded?.();
  }
}
