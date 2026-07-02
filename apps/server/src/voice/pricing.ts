export interface PriceCard {
  provider: string;
  model: string;
  unit: 'minute' | '1m_tokens' | '1m_chars';
  inputUsd?: number;
  outputUsd?: number;
  usd?: number;
  source: string;
}

export const PRICE_CARDS: readonly PriceCard[] = [
  {
    provider: 'openai',
    model: 'gpt-realtime',
    unit: 'minute',
    inputUsd: 0.06,
    outputUsd: 0.24,
    source: 'OpenAI public pricing, checked 2026-07-02',
  },
  {
    provider: 'openai',
    model: 'gpt-4o-mini',
    unit: '1m_tokens',
    inputUsd: 0.15,
    outputUsd: 0.6,
    source: 'OpenAI public pricing, checked 2026-07-02',
  },
  {
    provider: 'openai',
    model: 'gpt-4o-mini-tts',
    unit: '1m_chars',
    usd: 0.6,
    source: 'OpenAI public pricing, checked 2026-07-02',
  },
  {
    provider: 'deepgram',
    model: 'nova-3',
    unit: 'minute',
    usd: 0.0043,
    source: 'Deepgram public pricing, checked 2026-07-02',
  },
  {
    provider: 'elevenlabs',
    model: 'flash-v2.5',
    unit: '1m_chars',
    usd: 0.3,
    source: 'ElevenLabs public pricing, checked 2026-07-02',
  },
];

export function estimateConversationMinuteUsd(cards: readonly PriceCard[]): number {
  return cards.reduce((sum, card) => {
    if (card.unit === 'minute') return sum + (card.usd ?? 0) + (card.inputUsd ?? 0) + (card.outputUsd ?? 0);
    return sum;
  }, 0);
}
