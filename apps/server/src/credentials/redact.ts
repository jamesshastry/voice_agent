import type { Credentials } from './repo.js';

const SENSITIVE_KEYS: (keyof Credentials)[] = ['dob', 'insuranceMemberId'];

/** Returns a shallow-cloned credentials object with sensitive fields masked. Useful for logging. */
export function redactCredentials(creds: Credentials | null): Credentials | null {
  if (!creds) return null;
  const copy: Credentials = { ...creds };
  for (const key of SENSITIVE_KEYS) {
    if (copy[key]) {
      (copy as Record<string, unknown>)[key] = '***REDACTED***';
    }
  }
  if (copy.extra) {
    copy.extra = Object.fromEntries(
      Object.entries(copy.extra).map(([k, v]) => [k, v ? '***REDACTED***' : v]),
    );
  }
  return copy;
}
