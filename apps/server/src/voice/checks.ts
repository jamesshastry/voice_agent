// Tool and policy checks that don't need another provider account.

export interface ToolCallLike { name: string; args: Record<string, unknown> }
export function checkToolCall(call: ToolCallLike | null, expected: { name: string; required: string[]; values?: Record<string, unknown> }) {
  const failures: string[] = [];
  if (!call) return { pass: false, failures: ['no tool was called'] };
  if (call.name !== expected.name) failures.push(`called ${call.name}, not ${expected.name}`);
  for (const key of expected.required) if (!(key in call.args)) failures.push(`missing ${key}`);
  for (const [key, value] of Object.entries(expected.values ?? {})) {
    if (call.args[key] !== value) failures.push(`${key} was ${String(call.args[key])}, not ${String(value)}`);
  }
  return { pass: failures.length === 0, failures };
}

export function redactPii(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/\+?\d[\d\s().-]{8,}\d/g, '[phone]')
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[id]');
}

export function policyChecks(input: { transcript: string; recording: boolean; disclosure: string }) {
  return [
    { name: 'AI disclosure', pass: /AI/i.test(input.disclosure) },
    { name: 'Recording needs a choice', pass: !input.recording },
    { name: 'No plain email or phone in export', pass: redactPii(input.transcript) === input.transcript },
  ];
}
