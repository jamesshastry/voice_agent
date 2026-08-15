import WebSocket from 'ws';
import { config } from '../config.js';
import type { AgentDef } from '../agents/types.js';
import { getToolsByName } from '../tools/index.js';
import type { ToolContext } from '../tools/types.js';
import type { MetricEvent } from '../voice/metrics.js';

/**
 * Wraps an OpenAI Realtime API server-side WebSocket session.
 *
 * Used by MediaBridge for outbound/inbound phone calls (we proxy audio
 * through ourselves). Browser clients use a different flow — the browser
 * connects to OpenAI directly via WebRTC using an ephemeral token from
 * /api/sessions/orchestrator.
 *
 * Connects, configures turn detection/transcription, streams audio, and
 * executes the agent's allow-listed tools.
 */

export interface RealtimeSessionOpts {
  agent: AgentDef;
  toolContext: ToolContext;
  vadSilenceMs?: number;
  onAudioOut: (pcm16: Buffer) => void;
  onTranscriptDelta?: (role: 'user' | 'agent', text: string) => void;
  onToolCalled?: (name: string, args: unknown) => void;
  onMetric?: (ev: MetricEvent) => void;
  onEnded?: () => void;
}

export class RealtimeSession {
  private ws: WebSocket | null = null;
  private opts: RealtimeSessionOpts;

  constructor(opts: RealtimeSessionOpts) {
    this.opts = opts;
  }

  async connect(): Promise<void> {
    const url = `wss://api.openai.com/v1/realtime?model=${encodeURIComponent(config.OPENAI_REALTIME_MODEL)}`;
    this.ws = new WebSocket(url, {
      headers: {
        Authorization: `Bearer ${config.OPENAI_API_KEY}`,
        'OpenAI-Beta': 'realtime=v1',
      },
    });

    await new Promise<void>((resolve, reject) => {
      const w = this.ws!;
      w.once('open', () => resolve());
      w.once('error', (err) => reject(err));
    });

    // Send initial session.update
    const tools = getToolsByName(this.opts.agent.tools).map((t) => ({
      type: 'function' as const,
      name: t.name,
      description: t.description,
      parameters: t.parameters ?? { type: 'object', additionalProperties: true },
    }));

    this.send({
      type: 'session.update',
      session: {
        modalities: ['text', 'audio'],
        instructions: this.opts.agent.buildSystemPrompt(),
        voice: this.opts.agent.voice,
        input_audio_format: 'pcm16',
        output_audio_format: 'pcm16',
        input_audio_transcription: { model: config.OPENAI_TRANSCRIPTION_MODEL },
        turn_detection: {
          type: 'server_vad',
          ...(this.opts.vadSilenceMs ? { silence_duration_ms: this.opts.vadSilenceMs } : {}),
        },
        tools,
      },
    });

    this.ws.on('message', (raw) => this.handleMessage(raw.toString()));
    this.ws.on('close', () => this.opts.onEnded?.());
  }

  /** Ask the agent to speak, normally after the Twilio stream is ready. */
  startResponse(instructions?: string): void {
    this.send({
      type: 'response.create',
      ...(instructions ? { response: { instructions } } : {}),
    });
  }

  /** Push input audio (PCM16 mono 24kHz) to OpenAI. */
  pushAudio(pcm16: Buffer): void {
    this.send({
      type: 'input_audio_buffer.append',
      audio: pcm16.toString('base64'),
    });
  }

  /** Tell OpenAI we've finished sending audio for this turn. */
  commitAudio(): void {
    this.send({ type: 'input_audio_buffer.commit' });
  }

  cancel(): void {
    this.send({ type: 'response.cancel' });
    this.send({ type: 'input_audio_buffer.clear' });
    this.opts.onMetric?.({ name: 'agent_audio_stopped', at: Date.now() });
  }

  close(): void {
    this.ws?.close();
    this.ws = null;
  }

  private send(payload: object): void {
    this.ws?.send(JSON.stringify(payload));
  }

  private async handleMessage(raw: string): Promise<void> {
    let msg: { type: string; [k: string]: unknown };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    switch (msg.type) {
      case 'response.audio.delta': {
        const audio = Buffer.from((msg.delta as string) ?? '', 'base64');
        if (audio.length) {
          this.opts.onMetric?.({ name: 'agent_first_audio', at: Date.now() });
          this.opts.onAudioOut(audio);
        }
        break;
      }
      case 'response.audio_transcript.delta':
        this.opts.onTranscriptDelta?.('agent', (msg.delta as string) ?? '');
        break;
      case 'conversation.item.input_audio_transcription.completed':
        this.opts.onTranscriptDelta?.('user', (msg.transcript as string) ?? '');
        break;
      case 'input_audio_buffer.speech_stopped':
        this.opts.onMetric?.({ name: 'user_speech_end', at: Date.now() });
        break;
      case 'response.function_call_arguments.done':
        await this.runToolCall(msg);
        break;
      case 'error':
        this.opts.onMetric?.({ name: 'error', at: Date.now(), data: { source: 'openai', msg } });
        console.error('[RealtimeSession] OpenAI error:', msg);
        break;
    }
  }

  private async runToolCall(msg: { [k: string]: unknown }): Promise<void> {
    const name = msg.name as string;
    const callId = msg.call_id as string;
    const args = JSON.parse((msg.arguments as string) ?? '{}');
    this.opts.onToolCalled?.(name, args);
    this.opts.onMetric?.({ name: 'tool_called', at: Date.now(), data: { name } });

    let result: unknown;
    try {
      const { getTool } = await import('../tools/index.js');
      const tool = getTool(name);
      const parsed = tool.schema.parse(args);
      result = await tool.execute(parsed, this.opts.toolContext);
    } catch (err) {
      result = { error: String(err) };
    }

    this.send({
      type: 'conversation.item.create',
      item: {
        type: 'function_call_output',
        call_id: callId,
        output: JSON.stringify(result),
      },
    });
    this.send({ type: 'response.create' });
    if (name === 'end_call') {
      this.close();
    }
  }
}
