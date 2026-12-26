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

  async streamChat(input: Parameters<LlmProvider['streamChat']>[0]): Promise<any> {
    const stream = await (openai.chat.completions.create as any)({
      model: this.model,
      temperature: 0,
      stream: true,
      messages: [
        { role: 'system', content: input.systemPrompt },
        ...input.messages.map((msg:any) => msg.role==='tool'
          ? {role:'tool',tool_call_id:msg.toolCallId,content:msg.content}
          : {role:msg.role,content:msg.content || null, ...(msg.toolCalls?.length?{tool_calls:msg.toolCalls.map((t:any)=>({id:t.id,type:'function',function:{name:t.name,arguments:JSON.stringify(t.args)}}))}:{})}),
      ],
      tools: input.tools?.map(t=>({type:'function' as const,function:t})),
    } as any, { signal: input.signal });

    let text = ''; const calls=new Map<number,any>();
    for await (const chunk of stream) {
      for (const c of chunk.choices[0]?.delta?.tool_calls ?? []) {
        const cur=calls.get(c.index)??{id:'',name:'',args:''}; cur.id+=c.id??''; cur.name+=c.function?.name??''; cur.args+=c.function?.arguments??''; calls.set(c.index,cur);
      }
      const token = chunk.choices[0]?.delta?.content ?? '';
      if (!token) continue;
      text += token;
      input.onToken(token);
    }
    return { text, toolCalls:[...calls.values()].map(c=>({id:c.id,name:c.name,args:JSON.parse(c.args||'{}')})) };
  }
}
