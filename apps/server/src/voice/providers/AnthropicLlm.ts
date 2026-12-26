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
  async streamChat(input: Parameters<LlmProvider['streamChat']>[0]): Promise<any> {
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
        tools: input.tools?.map(t=>({name:t.name,description:t.description,input_schema:t.parameters})),
        messages: input.messages.map((m:any)=> m.role==='tool'
          ? {role:'user',content:[{type:'tool_result',tool_use_id:m.toolCallId,content:m.content}]}
          : {role:m.role,content:m.toolCalls?.length?[...(m.content?[{type:'text',text:m.content}]:[]),...m.toolCalls.map((t:any)=>({type:'tool_use',id:t.id,name:t.name,input:t.args}))]:m.content}),
      }),
      signal: input.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`Anthropic failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
    }
    const blocks=new Map<number,any>(); let text = '', buffered = '', inputTokens: number | undefined, outputTokens: number | undefined;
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
          if (event.type==='content_block_start' && event.content_block?.type==='tool_use') blocks.set(event.index,{id:event.content_block.id,name:event.content_block.name,args:''});
          if (event.delta?.type==='input_json_delta' && blocks.has(event.index)) blocks.get(event.index).args += event.delta.partial_json ?? '';
          if (event.type==='error') throw new Error(event.error?.message ?? 'Anthropic stream error');
          const token = event.delta?.type === 'text_delta' ? event.delta.text : '';
          if (token) { text += token; input.onToken(token); }
        } catch { /* Keep-alive or a partial line. */ }
      }
    }
    return { text, inputTokens, outputTokens, toolCalls:[...blocks.values()].map(c=>({id:c.id,name:c.name,args:JSON.parse(c.args||'{}')})) };
  }
}
