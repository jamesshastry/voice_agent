// Anthropic as a replay brain. The stream is read token by token, because
// time to first token is the whole point of comparing it.

import { config } from '../../config.js';
import type { LlmProvider } from './types.js';

export class AnthropicLlm implements LlmProvider {
  readonly id: string;
  constructor(private readonly model = process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5') {
    this.id = `anthropic:${model}`;
  }
  isAvailable(): boolean {
    return Boolean(config.ANTHROPIC_API_KEY?.trim());
  }
  async streamChat(input: Parameters<LlmProvider['streamChat']>[0]): Promise<{ text: string; inputTokens?: number; outputTokens?: number }> {
    if (!config.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not configured');
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': config.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 300,
        stream: true,
        system: input.systemPrompt,
        messages: input.messages,
      }),
      signal: input.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`Anthropic failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
    }
    let text = '', buffered = '', inputTokens: number | undefined, outputTokens: number | undefined;
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      buffered += decoder.decode(chunk, { stream: true });
      const lines = buffered.split('\n');
      buffered = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.startsWith('data:')) continue;
        try {
          const event = JSON.parse(line.slice(5).trim()) as any;
          if (event.type === 'message_start') inputTokens = event.message?.usage?.input_tokens;
          if (event.type === 'message_delta') outputTokens = event.usage?.output_tokens;
          const token = event.delta?.type === 'text_delta' ? event.delta.text : '';
          if (token) { text += token; input.onToken(token); }
        } catch { /* Keep-alive or a partial line. */ }
      }
    }
    return { text, inputTokens, outputTokens };
  }
}
