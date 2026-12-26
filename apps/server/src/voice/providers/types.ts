export interface SttProvider {
  id: string;
  isAvailable(): boolean;
  transcribe(pcm16: Buffer): Promise<{ text: string; durationMs?: number }>;
}

export interface LlmProvider {
  id: string;
  isAvailable(): boolean;
  streamChat(input: {
    systemPrompt: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    onToken(token: string): void;
    signal?: AbortSignal;
  }): Promise<{ text: string; inputTokens?: number; outputTokens?: number }>;
}

export interface TtsProvider {
  id: string;
  isAvailable(): boolean;
  synthesize(text: string, signal?: AbortSignal): AsyncIterable<Buffer>;
}
