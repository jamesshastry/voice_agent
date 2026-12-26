export interface SttProvider { id:string; isAvailable():boolean; transcribe(pcm16:Buffer):Promise<{text:string;durationMs?:number}> }
export interface ToolDefinition { name:string; description:string; parameters:Record<string,unknown> }
export interface ToolCall { id:string; name:string; args:Record<string,unknown> }
export interface ChatMessage { role:'user'|'assistant'|'tool'; content:string; toolCalls?:ToolCall[]; toolCallId?:string }
export interface LlmProvider {
  id:string; isAvailable():boolean;
  streamChat(input:{systemPrompt:string;messages:ChatMessage[];tools?:ToolDefinition[];onToken(token:string):void;signal?:AbortSignal}):
    Promise<{text:string;toolCalls?:ToolCall[];inputTokens?:number;outputTokens?:number}>;
}
export interface TtsProvider { id:string; isAvailable():boolean; synthesize(text:string,signal?:AbortSignal):AsyncIterable<Buffer> }
