import OpenAI from 'openai';
import { config } from '../../config.js';
import type { LlmProvider } from './types.js';

const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

export class OpenAiLlm implements LlmProvider {
  readonly id: string;

  constructor(private readonly model = config.OPENAI_TEXT_MODEL) {
    this.id = `openai:${model}`;
  }

  isAvailable(): boolean {
    return Boolean(config.OPENAI_API_KEY);
  }

  async streamChat(input: Parameters<LlmProvider['streamChat']>[0]): Promise<{ text: string }> {
    const stream = await openai.chat.completions.create({
      model: this.model,
      temperature: 0,
      stream: true,
      messages: [
        { role: 'system', content: input.systemPrompt },
        ...input.messages.map((msg) => ({
          role: msg.role,
          content: msg.content,
        })),
      ],
    }, { signal: input.signal });

    let text = '';
    for await (const chunk of stream) {
      const token = chunk.choices[0]?.delta?.content ?? '';
      if (!token) continue;
      text += token;
      input.onToken(token);
    }
    return { text };
  }
}
