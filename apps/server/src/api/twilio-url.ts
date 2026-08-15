export function buildTwilioRequestUrl(
  publicBaseUrl: string,
  rawUrl: string,
  isWebSocket: boolean,
): string {
  const base = isWebSocket ? publicBaseUrl.replace(/^http/, 'ws') : publicBaseUrl;
  return new URL(rawUrl, base).toString();
}
