/**
 * Memory interface — v1 is a no-op.
 *
 * v2 wires in vector store + episodic memory keyed off Conversation/Turn.
 * Agents will receive relevant context in their system prompts; this module
 * is the seam for that future.
 */

export interface MemoryItem {
  id: string;
  text: string;
  source: 'conversation' | 'profile' | 'preference';
  relevance: number; // 0..1
}

export interface MemoryQuery {
  userId: string;
  /** Free-text description of the situation needing context */
  situation: string;
  limit?: number;
}

export async function getRelevantContext(_query: MemoryQuery): Promise<MemoryItem[]> {
  // v1: no memory. Returns empty array.
  return [];
}
